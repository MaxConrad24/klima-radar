#!/usr/bin/env python3
"""Lädt die globalen CO2-Emissionen (Global Carbon Budget, via Our World in Data)
und schreibt data/emissions.json. Nur Standardbibliothek.

Einheiten: Gigatonnen CO2 (Gt CO2). OWID liefert Millionen Tonnen.
"""
from __future__ import annotations

import csv
import io
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "emissions.json"
URLS = [
    "https://raw.githubusercontent.com/owid/co2-data/master/owid-co2-data.csv",
    "https://owid-public.owid.io/data/co2/owid-co2-data.csv",
]


def num(x: str) -> float | None:
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def main() -> int:
    raw = None
    for u in URLS:
        try:
            req = urllib.request.Request(u, headers={"User-Agent": "klima-radar/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read().decode("utf-8")
            src_url = u
            break
        except Exception as exc:  # noqa: BLE001
            print(f"! {u}: {exc}", file=sys.stderr)
    if raw is None:
        print("Emissionsdaten nicht erreichbar – bestehende Datei bleibt.", file=sys.stderr)
        return 0

    rows = [r for r in csv.DictReader(io.StringIO(raw)) if r["country"] == "World"]
    rows.sort(key=lambda r: int(r["year"]))
    series = []
    for r in rows:
        y = int(r["year"])
        if y < 1850:
            continue
        fossil = num(r.get("co2"))
        total = num(r.get("co2_including_luc"))
        cum = num(r.get("cumulative_co2_including_luc"))
        if fossil is None and total is None:
            continue
        series.append({
            "year": y,
            "fossil": round(fossil / 1000, 3) if fossil is not None else None,
            "total": round(total / 1000, 3) if total is not None else None,
            "cumulative_total": round(cum / 1000, 1) if cum is not None else None,
        })
    if not series:
        print("Keine Weltdaten gefunden – bestehende Datei bleibt.", file=sys.stderr)
        return 0

    # Letztes Jahr mit vollständigen Gesamtemissionen
    last_total = max((s for s in series if s["total"] is not None and s["cumulative_total"] is not None),
                     key=lambda s: s["year"])
    out = {
        "updated": datetime.now(timezone.utc).isoformat(),
        "unit": "Gt CO2",
        "source": "Global Carbon Budget (Friedlingstein et al.), aufbereitet von Our World in Data",
        "source_url": "https://github.com/owid/co2-data",
        "data_url": src_url,
        "latest_year": series[-1]["year"],
        "latest_total_year": last_total["year"],
        "series": series,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Emissionen {series[0]['year']}–{series[-1]['year']} geschrieben "
          f"(Gesamt inkl. Landnutzung bis {last_total['year']}: {last_total['total']} Gt, "
          f"kumuliert {last_total['cumulative_total']} Gt).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
