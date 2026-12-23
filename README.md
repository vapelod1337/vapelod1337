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

- A repóba semmilyen személyes adat nem kerül.
- `config.js`: a háttérszerver címe. Amíg üres, az adatok csak a készüléken vannak, és bezárt appnál csak a naptárba áttett emlékeztetők szólnak.
- Szerverrel az adat és az értesítések szövege a készüléken, a helyreállító kódból képzett kulccsal titkosítódik. A szerver csak az időpontokat és a méretet látja.
- Egy fő készülék ír, a többi csak olvas.

## Háttérszerver

`server/`: egyfelhasználós Cloudflare Worker, egy Durable Objecttel. Az elsőként csatlakozó kód lefoglalja.
Telepítés: `cd server && npm install && npx wrangler deploy`, majd a kapott cím a `config.js`-be és az `index.html` CSP-jének `connect-src` részébe kerül.

## Fejlesztés

Nincs build lépés és függőség. `npm start` után http://localhost:8080, tesztek: `npm test`.
