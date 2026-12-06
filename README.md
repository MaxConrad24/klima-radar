# Klima·Radar

Tägliche Klimanachrichten, Studien, Videos und kritische Analysen – plus globale CO₂-Emissionen und das verbleibende CO₂-Budget.

## So funktioniert es

| Teil | Was | Wann |
|---|---|---|
| `scripts/fetch_feeds.py` | sammelt ~50 RSS-Feeds und YouTube-Kanäle aus `data/sources.json` → `data/news.json` | GitHub Action, 3× täglich |
| `scripts/fetch_emissions.py` | Global Carbon Budget (via Our World in Data) → `data/emissions.json` | GitHub Action, 3× täglich |
| `data/curated.json` | Tageslage: 8–12 von Claude ausgewählte und zusammengefasste Beiträge (siehe `CURATION.md`) | geplante Claude-Aufgabe, morgens |
| `data/budget.json` | verbleibendes CO₂-Budget (IGCC) und aktuelle Jahresrate (GCB) | bei neuen Berichten |
| `index.html`, `assets/` | statische Seite, Diagramme mit Chart.js | GitHub Pages |

## Quellen ändern

`data/sources.json` bearbeiten: Feed hinzufügen mit `name`, `url`, `lang` (`de`/`en`), `category` (`wissenschaft`, `news`, `extremwetter`, `analyse`) und `filter` (`true` = nur Einträge mit Klima-Stichworten). YouTube-Kanäle über ihren @-Handle. Der Quellenstatus steht unten auf der Seite.

## Lokal ansehen

```
python -m http.server 8000
```
dann http://localhost:8000 öffnen.
