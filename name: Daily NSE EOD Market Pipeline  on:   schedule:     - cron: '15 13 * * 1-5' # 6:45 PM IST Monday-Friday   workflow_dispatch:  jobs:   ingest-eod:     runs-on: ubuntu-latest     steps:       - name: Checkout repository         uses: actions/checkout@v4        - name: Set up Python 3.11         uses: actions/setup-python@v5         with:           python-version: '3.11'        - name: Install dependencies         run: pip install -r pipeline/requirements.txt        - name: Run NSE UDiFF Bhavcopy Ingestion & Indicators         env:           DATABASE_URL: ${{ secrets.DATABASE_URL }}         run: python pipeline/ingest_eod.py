name: Daily NSE EOD Market Pipeline

on:
  schedule:
    - cron: '15 13 * * 1-5' # 6:45 PM IST Monday-Friday
  workflow_dispatch:

jobs:
  ingest-eod:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Python 3.11
        uses: actions/setup-python@v5
        with:
          python-version: '3.11'

      - name: Install dependencies
        run: pip install -r pipeline/requirements.txt

      - name: Run NSE UDiFF Bhavcopy Ingestion & Indicators
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
        run: python pipeline/ingest_eod.py