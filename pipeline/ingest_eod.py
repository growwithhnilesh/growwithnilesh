import io
import os
import zipfile
from datetime import date, datetime, timedelta, timezone
import numpy as np
import pandas as pd
import psycopg2
from psycopg2.extras import execute_values
import requests

IST = timezone(timedelta(hours=5, minutes=30))
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Accept": "*/*",
    "Referer": "https://www.nseindia.com/",
}


def get_candidate_dates(days_back: int = 5):
    today_ist = datetime.now(IST).date()
    return [today_ist - timedelta(days=i) for i in range(days_back)]


def fetch_nse_udiff_bhavcopy(target_date: date):
    ymd = target_date.strftime("%Y%m%d")
    url = f"https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{ymd}_F_0000.csv.zip"
    resp = requests.get(url, headers=HEADERS, timeout=25)
    if resp.status_code != 200:
        return None, f"HTTP {resp.status_code}"
    with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
        csv_names = [n for n in zf.namelist() if n.lower().endswith(".csv")]
        if not csv_names:
            return None, "Empty zip archive"
        df = pd.read_csv(zf.open(csv_names[0]))
    return df, url


def compute_rsi(series: pd.Series, period: int = 14):
    if len(series) < period + 1:
        return None
    delta = series.diff()
    gain = delta.clip(lower=0).ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    rs = gain / loss.replace(0, np.nan)
    rsi = 100 - (100 / (1 + rs))
    val = rsi.iloc[-1]
    return round(float(val), 2) if pd.notna(val) else None


def run_pipeline():
    db_url = os.environ["DATABASE_URL"]
    conn = psycopg2.connect(db_url)
    df = None
    trade_date = None
    source_url = ""

    for d in get_candidate_dates(5):
        if d.weekday() >= 5:
            continue
        fetched, info = fetch_nse_udiff_bhavcopy(d)
        if fetched is not None and not fetched.empty:
            df = fetched
            trade_date = d
            source_url = info
            break

    with conn:
        with conn.cursor() as cur:
            if df is None:
                cur.execute(
                    """
                    INSERT INTO data_import_logs (run_date, exchange_code, source_name, status, error_message, completed_at)
                    VALUES (%s, 'NSE', 'NSE UDiFF Bhavcopy', 'SKIPPED', 'No new trading session file found', NOW());
                    """,
                    (datetime.now(IST).date(),),
                )
                print("No new NSE EOD file available (holiday/weekend or not yet published).")
                return

            eq = df[df["SctySrs"].astype(str).str.strip() == "EQ"].copy()
            eq = eq.dropna(subset=["ISIN", "TckrSymb", "ClsPric"])
            eq = eq.drop_duplicates(subset=["ISIN"], keep="first")

            stock_rows = [
                (
                    str(r["ISIN"]).strip(),
                    str(r["TckrSymb"]).strip(),
                    str(r.get("FinInstrmNm", r["TckrSymb"])).strip()[:250],
                    "NSE",
                    "EQ",
                    True,
                )
                for _, r in eq.iterrows()
            ]

            execute_values(
                cur,
                """
                INSERT INTO stocks (isin, nse_symbol, company_name, exchange, series, is_active)
                VALUES %s
                ON CONFLICT (isin) DO UPDATE SET
                    nse_symbol = EXCLUDED.nse_symbol,
                    company_name = EXCLUDED.company_name,
                    is_active = TRUE,
                    updated_at = NOW();
                """,
                stock_rows,
            )

            cur.execute("SELECT isin, id FROM stocks;")
            isin_to_id = dict(cur.fetchall())

            price_rows = []
            for _, r in eq.iterrows():
                sid = isin_to_id.get(str(r["ISIN"]).strip())
                if not sid:
                    continue
                price_rows.append((
                    sid,
                    "NSE",
                    trade_date,
                    float(r.get("OpnPric", r["ClsPric"])),
                    float(r.get("HghPric", r["ClsPric"])),
                    float(r.get("LwPric", r["ClsPric"])),
                    float(r["ClsPric"]),
                    float(r.get("PrvsClsgPric", r["ClsPric"])),
                    int(float(r.get("TtlTradgVol", 0))),
                    float(r.get("TtlTrfVal", 0)),
                ))

            execute_values(
                cur,
                """
                INSERT INTO daily_prices (
                    stock_id, exchange_code, trade_date, open_price, high_price,
                    low_price, close_price, prev_close, volume, traded_value
                ) VALUES %s
                ON CONFLICT (stock_id, exchange_code, trade_date) DO UPDATE SET
                    open_price = EXCLUDED.open_price,
                    high_price = EXCLUDED.high_price,
                    low_price = EXCLUDED.low_price,
                    close_price = EXCLUDED.close_price,
                    prev_close = EXCLUDED.prev_close,
                    volume = EXCLUDED.volume,
                    traded_value = EXCLUDED.traded_value;
                """,
                price_rows,
            )

            cur.execute(
                """
                SELECT stock_id, trade_date, close_price, prev_close, volume, traded_value
                FROM daily_prices
                WHERE trade_date >= (%s::date - INTERVAL '400 days')
                ORDER BY stock_id, trade_date ASC;
                """,
                (trade_date,),
            )
            hist_df = pd.DataFrame(
                cur.fetchall(),
                columns=["stock_id", "trade_date", "close", "prev_close", "volume", "traded_value"],
            )

            ind_rows = []
            for sid, grp in hist_df.groupby("stock_id"):
                closes = grp["close"].astype(float)
                vols = grp["volume"].astype(float)
                last = grp.iloc[-1]
                c = float(last["close"])
                pc = float(last["prev_close"]) if pd.notna(last["prev_close"]) else c
                chg_abs = round(c - pc, 2)
                chg_pct = round(((c - pc) / pc) * 100, 2) if pc else 0.0
                avg20 = int(vols.tail(20).mean()) if len(vols) else 0
                vol_ratio = round(float(last["volume"]) / avg20, 2) if avg20 > 0 else 1.0
                h52 = round(float(closes.tail(252).max()), 2)
                l52 = round(float(closes.tail(252).min()), 2)
                sma20 = round(float(closes.tail(20).mean()), 2) if len(closes) >= 20 else None
                sma50 = round(float(closes.tail(50).mean()), 2) if len(closes) >= 50 else None
                sma200 = round(float(closes.tail(200).mean()), 2) if len(closes) >= 200 else None
                rsi14 = compute_rsi(closes, 14)
                val_cr = round(float(last["traded_value"]) / 1e7, 2) if pd.notna(last["traded_value"]) else 0.0

                ind_rows.append((
                    sid, trade_date, c, pc, chg_abs, chg_pct, int(last["volume"]),
                    val_cr, avg20, vol_ratio, h52, l52, sma20, sma50, sma200, rsi14
                ))

            execute_values(
                cur,
                """
                INSERT INTO stock_indicators (
                    stock_id, trade_date, close_price, prev_close, change_abs, change_pct,
                    volume, value_cr, avg_vol_20d, vol_ratio_20d, high_52w, low_52w,
                    sma_20, sma_50, sma_200, rsi_14, updated_at
                ) VALUES %s
                ON CONFLICT (stock_id) DO UPDATE SET
                    trade_date = EXCLUDED.trade_date,
                    close_price = EXCLUDED.close_price,
                    prev_close = EXCLUDED.prev_close,
                    change_abs = EXCLUDED.change_abs,
                    change_pct = EXCLUDED.change_pct,
                    volume = EXCLUDED.volume,
                    value_cr = EXCLUDED.value_cr,
                    avg_vol_20d = EXCLUDED.avg_vol_20d,
                    vol_ratio_20d = EXCLUDED.vol_ratio_20d,
                    high_52w = EXCLUDED.high_52w,
                    low_52w = EXCLUDED.low_52w,
                    sma_20 = EXCLUDED.sma_20,
                    sma_50 = EXCLUDED.sma_50,
                    sma_200 = EXCLUDED.sma_200,
                    rsi_14 = EXCLUDED.rsi_14,
                    updated_at = NOW();
                """,
                ind_rows,
                template="(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NOW())",
            )

            cur.execute("DELETE FROM daily_prices WHERE trade_date < (CURRENT_DATE - INTERVAL '420 days');")
            cur.execute(
                """
                INSERT INTO data_import_logs (run_date, exchange_code, source_name, status, records_processed, completed_at)
                VALUES (%s, 'NSE', %s, 'SUCCESS', %s, NOW());
                """,
                (trade_date, source_url, len(price_rows)),
            )
    conn.close()
    print(f"Success: Imported {len(price_rows)} NSE EQ stocks for {trade_date}.")


if __name__ == "__main__":
    run_pipeline()