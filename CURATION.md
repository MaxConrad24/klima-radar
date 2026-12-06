# Anleitung für die tägliche Tageslage (Claude)

Diese Datei beschreibt, was die tägliche geplante Claude-Aufgabe tut. Repo: `MaxConrad24/klima-radar`, Branch `main`.

## Ablauf

1. `data/news.json` aus dem Repo lesen (vom nächtlichen RSS-Abruf). Einträge mit `first_seen` in den letzten ~30 Stunden sind die Kandidaten.
2. Zusätzlich im Web nach den wichtigsten Klima-Meldungen der letzten 24–36 Stunden suchen, die die Feeds verpasst haben: neue Studien (Nature, Science, PNAS, Nature Climate Change, AGU …), große Extremwetterereignisse, Klimapolitik (COP, EU, Deutschland, Dänemark), Emissions- und Temperaturberichte (Copernicus, WMO, NOAA, Global Carbon Project), YouTube-Videos seriöser Kanäle, sowie Analysen, die Klimakrise, Kapitalismus/politische Ökonomie und humanitäre Krisen zusammendenken.
3. **8–12 Einträge** auswählen. Mischung: mindestens 2 Wissenschaft, 2 Extremwetter/Auswirkungen (falls es welche gibt), 1–2 Analyse & Kritik, 0–2 Videos, Rest Nachrichten. Deutsch und Englisch gemischt. Keine Duplikate derselben Geschichte – die beste Quelle nehmen. Primärquellen (Studie, Bericht) vor Nacherzählung.
4. `data/curated.json` schreiben (Schema unten), dazu eine Kopie nach `data/curated/YYYY-MM-DD.json`.
5. Prüfen, ob ein neuer IGCC-Bericht (jeweils Juni) oder ein neues Global Carbon Budget (jeweils November) erschienen ist. Falls ja: `data/budget.json` mit den neuen Werten und Quellen aktualisieren.

## Schema `data/curated.json`

```json
{
  "date": "YYYY-MM-DD",
  "generated_at": "ISO-8601 mit Zeitzone",
  "lede": "2–3 kurze Absätze auf Deutsch, getrennt durch eine Leerzeile: Was ist heute wichtig und warum.",
  "items": [
    {
      "title": "Originaltitel",
      "url": "https://…",
      "source": "Medium / Journal / Kanal",
      "lang": "de | en",
      "category": "wissenschaft | news | extremwetter | analyse | video",
      "summary": "2–3 Sätze auf Deutsch in eigenen Worten (keine Zitate über 15 Wörter).",
      "why": "1 Satz: warum das relevant ist."
    }
  ]
}
```

## Regeln

- Zusammenfassungen immer in eigenen Worten auf Deutsch, auch für englische Quellen; Titel im Original.
- Nur Links, die tatsächlich geöffnet bzw. in Suchergebnissen gesehen wurden – nie URLs raten.
- Politisch: Kritische Analysen sind ausdrücklich erwünscht; Fakten und Meinung trotzdem kenntlich machen.
