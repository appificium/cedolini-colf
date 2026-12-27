# Architettura — Cedolini colf

Scelta di Dario (27 dic 2026): **React + Fastify + Postgres sulla VPS Hostinger**,
dietro Caddy con basic auth, come FabaTools. Repo privata su GitHub `appificium`
in attesa di approvazione esplicita; eventuale pubblicazione open source in seguito.

## Principi

- Il motore di calcolo (`packages/payroll`) è puro e testato: parità con l'app
  HTML originale verificata dai test golden prima di fidarsi dei numeri.
- La normativa (minimi CCNL, fasce INPS, Cas.Sa.Colf) è un dato per anno in
  `normative_years`, con fonte: aggiornare un anno = inserire righe.
- Importi in centesimi interi, ore come numeric. Niente float per i soldi.
- Un cedolino finalizzato è immutabile: le correzioni creano una revisione,
  con snapshot del calcolo, versione del motore e anno normativo.
- Dati personali (codici fiscali, firme) solo sulla VPS: DB mai esposto,
  backup giornaliero cifrato, nessun dato reale nei seed o nei test.

## Fasi

1. **Motore di calcolo + test di parità** ✅ (estratto dall'HTML v4.1)
2. **API Fastify + schema Postgres + import backup HTML** ✅ (anteprima con
   confronto, import finalizzato, bozza/finalizzazione/pagamenti, trimestre MAV)
3. **Interfaccia React** ✅ (anagrafiche/contratti, mese con anteprima, storico,
   cedolino stampabile/PDF da browser, firma su canvas salvata nel DB, import backup)
4. Riepilogo trimestrale MAV INPS, pagamenti, riepilogo annuale per CU
5. Deploy VPS (compose + Caddy basic auth) e backup automatico

## Tabelle 2026 riverificate (27/12/2026)

- Minimi orari non conviventi: Ministero del Lavoro, tabella minimi
  retributivi decorrenza 1/1/2026 (Commissione nazionale 11/2/2026):
  A 6,51 · AS 6,76 · B 7,01 · BS 7,45 · C 7,86 · CS 8,30 · D 9,57 · DS 9,97.
- Contributi INPS: Circolare n. 9 del 3/2/2026. Senza quota CUAF il totale
  orario è 1 centesimo in più rispetto a con CUAF (l'esenzione riguarda solo
  coniugi/parenti entro 3° grado conviventi); determinato con contributo
  addizionale 1,40% incluso nelle tabelle.
- Cas.Sa.Colf: 0,06 €/h (0,04 datore + 0,02 lavoratore), art. 54 CCNL,
  codice organizzazione F2 nel pagoPA trimestrale.

## Da verificare prima dell'uso reale
- Casi non coperti dall'originale: conviventi (vitto/alloggio), scatti di
  anzianità, permessi, maternità/infortunio, liquidazione fine rapporto.
