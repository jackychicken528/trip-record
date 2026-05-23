#!/usr/bin/env python3
"""Generate src/lib/airportData.js from OurAirports airports.csv."""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from urllib.request import urlopen


DEFAULT_URL = "https://davidmegginson.github.io/ourairports-data/airports.csv"
DEFAULT_OUTPUT = Path("src/lib/airportData.js")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract airports with IATA codes from OurAirports CSV."
    )
    parser.add_argument(
        "--csv",
        type=Path,
        help="Use a local airports.csv file instead of downloading it.",
    )
    parser.add_argument(
        "--url",
        default=DEFAULT_URL,
        help=f"CSV URL to download when --csv is not set. Default: {DEFAULT_URL}",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f"Generated JS module path. Default: {DEFAULT_OUTPUT}",
    )
    return parser.parse_args()


def read_csv_rows(args: argparse.Namespace) -> list[dict[str, str]]:
    if args.csv:
        with args.csv.open(newline="", encoding="utf-8") as handle:
            return list(csv.DictReader(handle))

    with urlopen(args.url) as response:
        text = response.read().decode("utf-8")
    return list(csv.DictReader(text.splitlines()))


def airport_record(row: dict[str, str]) -> list[object] | None:
    iata = row.get("iata_code", "").strip().upper()
    if not iata:
        return None

    latitude = row.get("latitude_deg", "").strip()
    longitude = row.get("longitude_deg", "").strip()
    if not latitude or not longitude:
        return None

    return [
        iata,
        row.get("icao_code", "").strip().upper(),
        row.get("name", "").strip(),
        row.get("municipality", "").strip(),
        row.get("iso_country", "").strip().upper(),
        round(float(latitude), 6),
        round(float(longitude), 6),
    ]


def render_js(airports: list[list[object]]) -> str:
    lines = [
        "// Generated from OurAirports airports.csv by scripts/generate_airport_data.py.",
        "// Fields: iata, icao, name, city, country, lat, lng.",
        "export const AIRPORTS = [",
    ]
    for airport in airports:
        lines.append(f"  {json.dumps(airport, ensure_ascii=True, separators=(',', ': '))},")
    lines.append("];")
    lines.append("")
    return "\n".join(lines)


def main() -> None:
    args = parse_args()
    airports = [
        record
        for row in read_csv_rows(args)
        if (record := airport_record(row)) is not None
    ]
    airports.sort(key=lambda airport: (airport[0], airport[4], airport[2]))

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(render_js(airports), encoding="utf-8")
    print(f"Wrote {len(airports)} airports with IATA codes to {args.output}")


if __name__ == "__main__":
    main()
