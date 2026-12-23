# Céltábla

Célok (havi, éves, 5 és 10 éves), ötletek, teendők, közelgő fizetnivalók és félretételek egy helyen.
Telepíthető webalkalmazás iPhone-ra, Androidra és MacBookra, internet nélkül is megnyílik.

## Közzététel

GitHub Pages: a repó **Settings → Pages** oldalán *Deploy from a branch*, majd az ág kiválasztása, mappa: `/ (root)`.
Az app címe ezután `https://vapelod1337.github.io/vapelod1337/`.

## Telepítés

- **iPhone:** Safari → Megosztás → Főképernyőhöz adás
- **Android:** Chrome → ⋮ → Telepítés
- **MacBook:** Safari → Fájl → Hozzáadás a Dockhoz (vagy Chrome-ban a telepítés ikon)

## Jó tudni

- Az adatok csak az adott készüléken vannak, a repóba semmi sem kerül. Készülékek között a Beállítások → Mentés fájlba / Visszatöltés viszi át őket; nincs automatikus szinkron.
- Az app saját értesítései nyitott app mellett érkeznek. Bezárt appnál a naptárba áttett emlékeztetők szólnak. Egyes naptárak (például a Google) importkor a saját alapértelmezett emlékeztetőjüket használhatják.

## Fejlesztés

Nincs build lépés és függőség. `npm start` után http://localhost:8080, tesztek: `npm test`.
