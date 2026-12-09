# Checklist manutenzione antincendio

App per i tecnici: si sceglie cliente e tipo di controllo, si compilano le voci
della check list cartacea (C / NA / NE / NC, note, RNC), firmano tecnico e cliente
e si invia. Lo script Google registra tutto nel foglio, crea il rapporto PDF nello
stesso schema del modulo cartaceo e lo manda per email all'ufficio.

Funziona anche senza campo: gli invii restano in coda e partono da soli al ritorno
della linea. Una check list lasciata a metà si riprende dalla schermata iniziale.

## File

- `config.js` — indirizzo dello script Google e codice app (unico file da compilare)
- `checklist.js` — le 11 check list trascritte dai moduli DCDG002-1
- `app.js`, `index.html` — la app
- `sw.js` — funzionamento senza linea

## Check list incluse

Estintori UNI 9994-1 (controllo periodico, revisione programmata, collaudo) ·
gruppo elettropompa · gruppo motopompa · elettropompa + motopompa · sprinkler a umido ·
sprinkler a secco · rete idrica · rilevazione incendio · illuminazione di sicurezza ·
evacuatori fumo e calore · serramenti tagliafuoco · cassetta pronto soccorso.

## Dopo ogni modifica

Aumentare il numero di versione in `sw.js`, altrimenti i telefoni continuano a
usare la copia in memoria.
