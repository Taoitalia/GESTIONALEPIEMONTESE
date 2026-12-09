/* Checklist manutenzione antincendio — logica della app.
   Una VISITA = un cliente; dentro la visita si aggiungono quanti INTERVENTI
   servono (stesso tipo o tipi diversi). Ogni intervento: voci una per
   videata -> documento -> firma tecnico -> firma cliente -> PDF protetto. */
(function () {
  "use strict";

  var CFG = window.CONFIG || {};
  var LISTE = window.CHECKLIST || [];
  var CHIAVI = {
    tecnico: "ai.tecnico", dispositivo: "ai.dispositivo", clienti: "ai.clienti",
    coda: "ai.coda", visita: "ai.visita", ultimaLista: "ai.ultimaLista", piani: "ai.piani"
  };

  var el = function (id) { return document.getElementById(id); };
  var stato = { tecnico: "", clienti: [], visita: null, it: null, lista: null, daDocumento: false };

  function configurata() { return !!(CFG.URL_SCRIPT && CFG.URL_SCRIPT.indexOf("/exec") > -1); }

  // ---------- memoria locale ----------
  function leggi(chiave, riserva) {
    try { var v = localStorage.getItem(chiave); return v === null ? riserva : JSON.parse(v); }
    catch (e) { return riserva; }
  }
  function scrivi(chiave, valore) {
    try { localStorage.setItem(chiave, JSON.stringify(valore)); return true; }
    catch (e) { return false; }
  }
  function togli(chiave) { try { localStorage.removeItem(chiave); } catch (e) {} }
  function salvaVisita() {
    if (!stato.visita) return true;
    var ok = scrivi(CHIAVI.visita, stato.visita);
    if (!ok) alert("Memoria del dispositivo piena: invia i documenti in attesa (Impostazioni) per liberare spazio.");
    return ok;
  }

  // ---------- navigazione ----------
  var SCHERMATE = ["s-registrazione", "s-home", "s-visita", "s-dispositivo", "s-modifica", "s-sezione", "s-nuovo", "s-verifica", "s-nc", "s-documento", "s-impostazioni"];
  function mostra(id) {
    SCHERMATE.forEach(function (s) { el(s).classList.toggle("nascosto", s !== id); });
    window.scrollTo(0, 0);
  }
  function avanzamento(p) { el("avanzamento").style.width = p + "%"; }
  function trovaLista(id) {
    for (var i = 0; i < LISTE.length; i++) if (LISTE[i].id === id) return LISTE[i];
    return null;
  }
  function idCasuale() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return "id-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
  }
  /** Numero documento leggibile, unico anche senza linea: AAAAMMGG-XXXX */
  function numeroDocumento() {
    var d = new Date(), p = function (n) { return ("0" + n).slice(-2); };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" +
      Math.random().toString(36).slice(2, 6).toUpperCase();
  }
  function oggi() {
    return new Date().toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }

  // ---------- collegamento a Google ----------
  function scaricaClienti() {
    if (!configurata()) return Promise.reject(new Error("non configurata"));
    var url = CFG.URL_SCRIPT + "?azione=config&codice=" + encodeURIComponent(CFG.CODICE_APP) + "&t=" + Date.now();
    return fetch(url, { method: "GET", redirect: "follow" })
      .then(function (r) { if (!r.ok) throw new Error("risposta " + r.status); return r.json(); })
      .then(function (c) {
        if (!c || c.ok !== true) throw new Error((c && c.errore) || "rifiutata");
        scrivi(CHIAVI.clienti, c.clienti || []);
        return c;
      });
  }
  /* Apps Script non gestisce la richiesta preliminare del browser per
     application/json: si manda come testo semplice, il contenuto e' JSON. */
  function inviaUna(pacco) {
    if (!configurata()) return Promise.reject(new Error("non configurata"));
    return fetch(CFG.URL_SCRIPT, {
      method: "POST", redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(pacco)
    }).then(function (r) {
      if (!r.ok) throw new Error("risposta " + r.status);
      return r.json();
    }).then(function (d) {
      if (!d || d.ok !== true) throw new Error((d && d.errore) || "rifiutata");
      return d;
    });
  }

  // ---------- coda di invio ----------
  function coda() { var c = leggi(CHIAVI.coda, []); return Array.isArray(c) ? c : []; }
  function aggiornaAvvisoCoda() {
    var n = coda().length;
    ["avviso-coda", "avviso-coda-2"].forEach(function (id) {
      var box = el(id);
      box.classList.toggle("nascosto", n === 0);
      if (n > 0) box.textContent = (n === 1 ? "1 documento non ancora trasmesso" : n + " documenti non ancora trasmessi") +
        " all'ufficio: partiranno da soli appena torna il collegamento.";
    });
  }
  var codaInCorso = false;
  function svuotaCoda() {
    if (codaInCorso) return Promise.resolve(0);
    var inCoda = coda();
    if (!inCoda.length || !configurata()) return Promise.resolve(0);
    codaInCorso = true;
    var inviate = 0;
    return inCoda.reduce(function (catena, pacco) {
      return catena.then(function () {
        return inviaUna(pacco).then(function () {
          inviate++;
          scrivi(CHIAVI.coda, coda().filter(function (p) { return p.uuid !== pacco.uuid; }));
          segnaInviato(pacco.uuid);
        });
      });
    }, Promise.resolve())
      .catch(function () {})
      .then(function () { codaInCorso = false; aggiornaAvvisoCoda(); return inviate; });
  }
  function segnaInviato(uuid) {
    if (!stato.visita) return;
    stato.visita.interventi.forEach(function (it) { if (it.id === uuid) it.inviato = true; });
    salvaVisita();
    if (!el("s-visita").classList.contains("nascosto")) disegnaVisita();
  }

  // ---------- primo accesso ----------
  function iniziali(nome) {
    var p = nome.trim().split(/\s+/);
    return ((p[0] || "")[0] || "").toUpperCase() + ((p[1] || "")[0] || "").toUpperCase();
  }
  function registraTecnico(nome) {
    nome = String(nome || "").trim().replace(/\s+/g, " ");
    if (nome.length < 3 || nome.indexOf(" ") < 0) { alert("Inserisci nome e cognome per esteso."); return false; }
    scrivi(CHIAVI.tecnico, nome);
    if (!leggi(CHIAVI.dispositivo, null)) scrivi(CHIAVI.dispositivo, idCasuale());
    stato.tecnico = nome;
    el("iniziali").textContent = iniziali(nome) || "—";
    el("sottotitolo").textContent = nome;
    return true;
  }

  // ---------- home: dati della visita ----------
  function preparaHome(modifica) {
    stato.clienti = leggi(CHIAVI.clienti, []) || [];
    var sel = el("campo-cliente");
    sel.innerHTML = "";
    sel.appendChild(new Option("— scegli il cliente —", ""));
    stato.clienti.forEach(function (c, i) {
      sel.appendChild(new Option(c.sede ? (c.nome + " — " + c.sede) : c.nome, "c" + i));
    });
    sel.appendChild(new Option("Altro cliente (scrivo il nome)", "__altro__"));

    var v = modifica ? stato.visita : null;
    if (v) {
      var trovato = "";
      stato.clienti.forEach(function (c, i) { if (c.nome === v.cliente) trovato = "c" + i; });
      sel.value = trovato || "__altro__";
      el("campo-cliente-libero").value = trovato ? "" : v.cliente;
      el("campo-ubicazione").value = v.ubicazione || "";
      el("campo-altri").value = v.altri || "";
    } else {
      sel.value = ""; el("campo-cliente-libero").value = "";
      el("campo-ubicazione").value = ""; el("campo-altri").value = "";
    }
    el("saluto").textContent = v ? "Dati della visita" : "Ciao " + stato.tecnico.split(" ")[0];
    el("btn-apri-visita").textContent = v ? "Salva e torna alla visita" : "Inizia la visita";
    el("data-oggi").textContent = oggi();
    aggiornaCampoCliente();
    if (v) el("piani-assegnati").innerHTML = ""; else disegnaPianiHome();

    var avvisoCfg = el("avviso-config");
    avvisoCfg.classList.toggle("nascosto", configurata());
    if (!configurata()) avvisoCfg.textContent = "La app non è ancora collegata all'ufficio: va completato il file config.js. I documenti restano salvati sul dispositivo.";
    aggiornaAvvisoCoda();
    avanzamento(0);
    mostra("s-home");
  }
  function aggiornaCampoCliente() {
    var v = el("campo-cliente").value;
    el("riga-cliente-libero").classList.toggle("nascosto", v !== "__altro__");
    if (v && v !== "__altro__" && !el("campo-ubicazione").value) {
      var c = stato.clienti[parseInt(v.slice(1), 10)];
      if (c && c.sede) el("campo-ubicazione").value = c.sede;
    }
  }
  function apriVisita() {
    var v = el("campo-cliente").value, cliente = "";
    if (v === "__altro__") cliente = el("campo-cliente-libero").value.trim().replace(/\s+/g, " ");
    else if (v) cliente = stato.clienti[parseInt(v.slice(1), 10)].nome;
    if (cliente.length < 2) { alert("Indica il cliente."); return; }
    var dati = { cliente: cliente, ubicazione: el("campo-ubicazione").value.trim(), altri: el("campo-altri").value.trim() };
    if (stato.visita) {
      // modifica: vale solo per gli interventi non ancora chiusi
      stato.visita.cliente = dati.cliente; stato.visita.ubicazione = dati.ubicazione; stato.visita.altri = dati.altri;
    } else {
      stato.visita = { id: idCasuale(), tecnico: stato.tecnico, aperta_il: new Date().toISOString(), interventi: [],
                       cliente: dati.cliente, ubicazione: dati.ubicazione, altri: dati.altri };
    }
    salvaVisita();
    disegnaVisita();
  }

  // ---------- visita: elenco interventi ----------
  function statoIntervento(it, l) {
    if (it.stato === "chiuso") return { cls: "chiuso", testo: it.inviato ? "PDF creato · inviato" : "PDF creato" };
    var fatte = it.risposte.filter(function (r) { return r.e; }).length;
    if (fatte < l.voci.length) return { cls: "compilazione", testo: fatte + " di " + l.voci.length };
    return { cls: "firma", testo: "Da firmare" };
  }
  function disegnaVisita() {
    var v = stato.visita;
    el("visita-cliente").textContent = v.cliente;
    el("visita-det").textContent = [v.ubicazione, "tecnico " + v.tecnico + (v.altri ? ", " + v.altri : "")]
      .filter(Boolean).join(" · ");
    var cont = el("elenco-interventi");
    cont.innerHTML = "";
    if (!v.interventi.length) {
      cont.innerHTML = "<div class='vuoto'>Nessun intervento ancora. Aggiungi la prima check list.</div>";
    }
    v.interventi.forEach(function (it) {
      var l = trovaLista(it.listaId); if (!l) return;
      var st = statoIntervento(it, l);
      var b = document.createElement("button"); b.type = "button"; b.className = "intervento";
      var ic = document.createElement("span"); ic.className = "ico-piccola"; ic.innerHTML = icona(iconaLista(l.id));
      b.appendChild(ic);
      var info = document.createElement("div"); info.className = "info";
      var t = document.createElement("div"); t.className = "tit"; t.textContent = l.nome;
      var s = document.createElement("div"); s.className = "sub";
      s.textContent = (it.identificativo ? it.identificativo + " · " : "") + "doc. " + it.documento;
      info.appendChild(t); info.appendChild(s);
      var pill = document.createElement("span"); pill.className = "stato " + st.cls; pill.textContent = st.testo;
      b.appendChild(info); b.appendChild(pill);
      b.addEventListener("click", function () { apriIntervento(it.id); });
      cont.appendChild(b);
    });
    disegnaMenu();
    disegnaBloccoPiano();
    var aperti = v.interventi.filter(function (it) { return it.stato !== "chiuso"; }).length;
    el("btn-chiudi-visita").textContent = aperti ? "Chiudi la visita (" + aperti + " da completare)" : "Chiudi la visita";
    stato.it = null; stato.lista = null;
    aggiornaAvvisoCoda();
    avanzamento(0);
    mostra("s-visita");
  }

  function chiudiVisita() {
    var aperti = stato.visita.interventi.filter(function (it) { return it.stato !== "chiuso"; });
    var msg = aperti.length
      ? "Ci sono " + aperti.length + " interventi senza PDF: chiudendo la visita verranno eliminati. Continuare?"
      : "Chiudere la visita? I PDF creati sono già stati inviati o sono in coda di invio.";
    if (!confirm(msg)) return;
    stato.visita = null;
    togli(CHIAVI.visita);
    svuotaCoda().then(scaricaPiani).then(function () { if (!stato.visita && !el("s-home").classList.contains("nascosto")) preparaHome(); }).catch(function () {});
    preparaHome();
  }

  // ---------- menu principale ----------
  /* Simboli disegnati a linee (24x24): restano nitidi su ogni schermo. */
  var ICONE = {
    estintore: '<path d="M9 8h6v12a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/><path d="M10 8V5.5h4V8"/><path d="M14 5.5h2.5l2.5 2.5"/><path d="M12 3v2.5"/><path d="M9 13h6"/>',
    porta: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M3.5 21h17"/><path d="M14 11.5v1.5"/><path d="M9 7h4"/>',
    luce: '<rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M7 12h9"/><path d="M13.5 9.5 16 12l-2.5 2.5"/><path d="M5 4l1.5 2M19 4l-1.5 2M12 3v2.5"/>',
    acqua: '<path d="M12 3.5s6 6.2 6 10.5a6 6 0 0 1-12 0c0-4.3 6-10.5 6-10.5z"/><path d="M9.5 14.5a2.6 2.6 0 0 0 2.5 2.5"/>',
    pompa: '<circle cx="9.5" cy="12.5" r="5"/><circle cx="9.5" cy="12.5" r="1.4"/><path d="M14.5 10.5h6v4h-6"/><path d="M5.5 20.5h8"/><path d="M9.5 17.5v3"/><path d="M9.5 4v3.5"/>',
    rilevatore: '<path d="M3.5 5h17"/><path d="M5.5 5v1.5c0 2.8 2.9 4.5 6.5 4.5s6.5-1.7 6.5-4.5V5"/><path d="M8.5 14.5c-.8 1.2.8 2.3 0 3.5M12 14.5c-.8 1.2.8 2.3 0 3.5M15.5 14.5c-.8 1.2.8 2.3 0 3.5"/>',
    sprinkler: '<path d="M12 3v5"/><path d="M8 8h8"/><path d="M10 8l1 4h2l1-4"/><path d="M12 15v1.5M8 14.5l-1.2 2M16 14.5l1.2 2M5 13l-2 1M19 13l2 1M12 19.5v1M7.5 19l-.8 1.5M16.5 19l.8 1.5"/>',
    efc: '<path d="M3 20.5h18"/><path d="M4.5 20.5 8 13.5h8l3.5 7"/><path d="M12 11V3"/><path d="M9 6l3-3 3 3"/><path d="M7.5 9.5l1.5-1.5M16.5 9.5 15 8"/>',
    soccorso: '<rect x="3" y="6.5" width="18" height="13.5" rx="2"/><path d="M9 6.5V4.5h6v2"/><path d="M12 10v6.5M8.75 13.25h6.5"/>',
    controllo: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M8.5 13l2.5 2.5 4.5-4.5"/>',
    revisione: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.3-.6-.6-2.3z"/>',
    collaudo: '<path d="M4 16.5a8 8 0 1 1 16 0"/><path d="M12 16.5l4-5"/><path d="M6.5 16.5h1M16.5 16.5h1M12 8.5v1"/><circle cx="12" cy="16.5" r="1.3"/>'
  };
  function icona(nome) {
    return '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONE[nome] || ICONE.controllo) + '</svg>';
  }
  var ICONA_LISTA = { "EST-CP": "controllo", "EST-RP": "revisione", "EST-CL": "collaudo", S32: "porta", S37: "luce",
    S56: "acqua", S04: "pompa", S05: "pompa", S06: "pompa", R01: "rilevatore", S07: "sprinkler", S08: "sprinkler", S25: "efc", PS30: "soccorso" };
  function iconaLista(id) { return ICONA_LISTA[id] || "controllo"; }

  /* Le sei voci del menu principale; quelle con piu' check list aprono le sottosezioni. */
  var MENU = [
    { titolo: "Estintori", icona: "estintore", liste: ["EST-CP", "EST-RP", "EST-CL"] },
    { titolo: "Serramenti tagliafuoco", icona: "porta", liste: ["S32"] },
    { titolo: "Illuminazione di sicurezza", icona: "luce", liste: ["S37"] },
    { titolo: "Impianto idrico e gruppi pressurizzazione", icona: "acqua", liste: ["S56", "S04", "S05", "S06"] },
    { titolo: "Impianto rilevazione incendio, sprinkler ed evacuatori fumo/calore", icona: "rilevatore", liste: ["R01", "S07", "S08", "S25"] },
    { titolo: "Cassetta pronto soccorso", icona: "soccorso", liste: ["PS30"] }
  ];
  function vocePerLista(id) {
    for (var i = 0; i < MENU.length; i++) if (MENU[i].liste.indexOf(id) > -1) return MENU[i];
    return null;
  }
  function nomeBreve(l) { return l.sottotipo || l.nome; }
  function contaInVisita(ids) {
    return stato.visita.interventi.filter(function (it) { return ids.indexOf(it.listaId) > -1; }).length;
  }
  function bottoneMenu(titolo, sotto, ic, conta, azione) {
    var b = document.createElement("button"); b.type = "button"; b.className = "voce-menu";
    var i = document.createElement("span"); i.className = "ico"; i.innerHTML = icona(ic);
    var t = document.createElement("span"); t.className = "tt"; t.textContent = titolo;
    var sm = document.createElement("small"); sm.textContent = sotto;
    var tx = document.createElement("span"); tx.className = "testi"; tx.appendChild(t); tx.appendChild(sm);
    b.appendChild(i); b.appendChild(tx);
    if (conta) { var c = document.createElement("span"); c.className = "conta"; c.textContent = conta; c.title = "interventi in questa visita"; b.appendChild(c); }
    b.addEventListener("click", azione);
    return b;
  }
  function disegnaMenu() {
    var box = el("menu-principale");
    box.innerHTML = "";
    MENU.forEach(function (m) {
      var liste = m.liste.map(trovaLista).filter(Boolean);
      var sotto = liste.length > 1 ? liste.length + " tipi di intervento" : liste[0].voci.length + " punti di controllo";
      box.appendChild(bottoneMenu(m.titolo, sotto, m.icona, contaInVisita(m.liste), function () {
        if (liste.length > 1) apriSezione(m); else preparaNuovo(liste[0].id);
      }));
    });
  }
  function apriSezione(m) {
    stato.sezione = m;
    el("sezione-titolo").textContent = m.titolo;
    el("sezione-sotto").textContent = stato.visita.cliente + " · scegli il tipo di intervento";
    var box = el("menu-sezione");
    box.innerHTML = "";
    m.liste.map(trovaLista).filter(Boolean).forEach(function (l) {
      box.appendChild(bottoneMenu(nomeBreve(l), l.voci.length + " punti di controllo" + (l.norma ? " · " + l.norma : ""),
        iconaLista(l.id), contaInVisita([l.id]), function () { preparaNuovo(l.id); }));
    });
    avanzamento(0);
    mostra("s-sezione");
  }
  function tornaAlMenu() {
    salvaNoteDocumento();
    salvaVisita();
    stato.daDocumento = false;
    if (stato.visita) disegnaVisita(); else preparaHome();
  }

  // ---------- nuovo intervento ----------
  function preparaNuovo(id) {
    var l = trovaLista(id), m = vocePerLista(id);
    stato.nuovaLista = l;
    el("nuovo-sezione").textContent = m && m.liste.length > 1 ? m.titolo : "Nuovo intervento";
    el("nuovo-nome").textContent = nomeBreve(l);
    el("nuovo-sotto").textContent = stato.visita.cliente + (stato.visita.ubicazione ? " — " + stato.visita.ubicazione : "");
    el("btn-torna-sezione").classList.toggle("nascosto", !(m && m.liste.length > 1));
    el("campo-identificativo").value = "";
    aggiornaAiutoTipo();
    mostra("s-nuovo");
    setTimeout(function () { el("campo-identificativo").focus(); }, 150);
  }
  function listaScelta() { return stato.nuovaLista || null; }
  function stessoTipo(id) {
    return stato.visita.interventi.filter(function (it) { return it.listaId === id; });
  }
  function aggiornaAiutoTipo() {
    var l = listaScelta();
    el("aiuto-tipo").textContent = l ? l.voci.length + " punti di controllo · " + l.modulo + " · versione " + l.versione +
      (l.norma ? " · rif. norm. " + l.norma : "") : "";
    var gia = l ? stessoTipo(l.id).length : 0;
    var estintore = l && l.gruppo === "Estintori";
    el("campo-identificativo").placeholder = estintore
      ? "Es. postazione 12 — matricola 123456"
      : "Es. Gruppo pompe 2, Porta REI n. 12, Piano terra";
    el("ident-facolt").textContent = gia ? "(obbligatorio)" : "(facoltativo)";
    el("aiuto-ident").textContent = gia
      ? "In questa visita c'è già " + (gia === 1 ? "un intervento" : gia + " interventi") + " di questo tipo: indica quale " + (estintore ? "estintore" : "impianto") + " stai controllando."
      : estintore ? "Indica postazione e/o matricola dell'estintore." : "Serve a distinguere più interventi dello stesso tipo.";
  }
  function iniziaIntervento() {
    var l = listaScelta();
    if (!l) { tornaAlMenu(); return; }
    var ident = el("campo-identificativo").value.trim().replace(/\s+/g, " ");
    var gia = stessoTipo(l.id);
    if (gia.length) {
      if (ident.length < 2) { alert("Indica l'impianto (es. Gruppo pompe 2): serve a distinguerlo dall'altro intervento dello stesso tipo."); el("campo-identificativo").focus(); return; }
      var doppio = gia.some(function (it) { return (it.identificativo || "").toLowerCase() === ident.toLowerCase(); });
      if (doppio) { alert("C'è già un intervento \"" + l.nome + "\" con questo identificativo."); return; }
      // il primo intervento dello stesso tipo, se senza nome, prende un identificativo di default
      gia.forEach(function (it, n) { if (!it.identificativo && it.stato !== "chiuso") it.identificativo = "n. " + (n + 1); });
    }
    var it = {
      id: idCasuale(), documento: numeroDocumento(), listaId: l.id, identificativo: ident,
      creato_il: new Date().toISOString(), stato: "compilazione", indice: 0,
      risposte: l.voci.map(function () { return { e: "", nota: "", rnc: false }; }),
      noteGenerali: "", firme: {}
    };
    stato.visita.interventi.push(it);
    salvaVisita();
    stato.it = it; stato.lista = l; stato.daDocumento = false;
    mostraVoce();
  }

  function apriIntervento(id) {
    var it = null;
    stato.visita.interventi.forEach(function (x) { if (x.id === id) it = x; });
    if (!it) return;
    stato.it = it; stato.lista = trovaLista(it.listaId); stato.daDocumento = false;
    var vuota = primaVuota();
    if (it.stato === "chiuso" || vuota === -1) { mostraDocumento(); return; }
    it.indice = vuota;
    mostraVoce();
  }

  // ---------- compilazione: una videata per voce ----------
  function primaVuota() {
    for (var i = 0; i < stato.it.risposte.length; i++) if (!stato.it.risposte[i].e) return i;
    return -1;
  }
  function vaiAvanti() {
    if (stato.daDocumento) { stato.daDocumento = false; mostraDocumento(); return; }
    var prossima = stato.it.indice + 1;
    if (prossima >= stato.it.risposte.length) {
      var vuota = primaVuota();
      if (vuota > -1) { stato.it.indice = vuota; mostraVoce(); alert("La voce " + (vuota + 1) + " non è ancora compilata."); return; }
      mostraDocumento(); return;
    }
    stato.it.indice = prossima;
    mostraVoce();
  }
  function mostraVoce() {
    var l = stato.lista, it = stato.it, i = it.indice, r = it.risposte[i], tot = l.voci.length;
    var parti = l.voci[i].split(" — ");
    el("cart-cod").textContent = l.nome + (it.identificativo ? " — " + it.identificativo : "");
    el("cart-det").textContent = stato.visita.cliente + (stato.visita.ubicazione ? " — " + stato.visita.ubicazione : "");
    el("num-verifica").textContent = "Voce " + (i + 1) + " di " + tot;
    el("testo-verifica").textContent = parti[0];
    el("testo-verifica").classList.toggle("lungo", parti[0].length > 110);
    el("sugg-verifica").textContent = parti.slice(1).join(" — ");
    var notaVisibile = !!r.nota && r.e !== "NC";
    el("campo-nota-voce").value = r.e === "NC" ? "" : r.nota;
    el("campo-nota-voce").classList.toggle("nascosto", !notaVisibile);
    el("btn-agg-nota").classList.toggle("nascosto", notaVisibile);
    Array.prototype.forEach.call(document.querySelectorAll(".scelta"), function (b) {
      b.classList.toggle("scelto", b.getAttribute("data-e") === r.e);
    });
    el("btn-indietro").style.visibility = i === 0 ? "hidden" : "visible";
    el("btn-al-documento").classList.toggle("nascosto", !stato.daDocumento);
    avanzamento(Math.round(i / tot * 100));
    salvaVisita();
    mostra("s-verifica");
  }
  function scegli(e) {
    var r = stato.it.risposte[stato.it.indice];
    if (e === "NC") { apriNC(); return; }
    r.e = e; r.rnc = false;
    r.nota = el("campo-nota-voce").value.trim();
    salvaVisita();
    vaiAvanti();
  }
  function apriNC() {
    var i = stato.it.indice, r = stato.it.risposte[i];
    el("num-nc").textContent = "Voce " + (i + 1) + " di " + stato.it.risposte.length;
    el("voce-nc").textContent = stato.lista.voci[i].split(" — ")[0];
    el("campo-nc").value = r.nota || el("campo-nota-voce").value.trim();
    el("spunta-rnc").checked = r.e === "NC" && r.rnc;
    mostra("s-nc");
    setTimeout(function () { el("campo-nc").focus(); }, 120);
  }
  function confermaNC() {
    var nota = el("campo-nc").value.trim();
    if (nota.length < 3) { alert("Descrivi la non conformità riscontrata."); el("campo-nc").focus(); return; }
    var r = stato.it.risposte[stato.it.indice];
    r.e = "NC"; r.nota = nota; r.rnc = el("spunta-rnc").checked;
    salvaVisita();
    vaiAvanti();
  }

  // ---------- documento: check list compilata, firme in fondo, PDF ----------
  function conteggi(it) {
    var k = { C: 0, NA: 0, NE: 0, NC: 0, RNC: 0 };
    it.risposte.forEach(function (r) { if (k[r.e] !== undefined) k[r.e]++; if (r.e === "NC" && r.rnc) k.RNC++; });
    return k;
  }
  function dt(dl, k, v) {
    var a = document.createElement("dt"); a.textContent = k;
    var b = document.createElement("dd"); b.textContent = v;
    dl.appendChild(a); dl.appendChild(b);
  }
  function mostraDocumento() {
    var v = stato.visita, it = stato.it, l = stato.lista;
    var chiuso = it.stato === "chiuso";
    var firmato = !!(it.firme.tecnico && it.firme.tecnico.src);
    if (!chiuso) it.stato = "firma";
    salvaVisita();

    el("banner-chiuso").classList.toggle("nascosto", !chiuso);
    el("doc-azienda").textContent = CFG.NOME_AZIENDA || "";
    el("doc-modulo").textContent = l.modulo + " · v." + l.versione;
    el("doc-nome").textContent = l.nome + (l.norma ? " — rif. " + l.norma : "");
    var dl = el("doc-dati"); dl.innerHTML = "";
    dt(dl, "Cliente", v.cliente);
    if (v.ubicazione) dt(dl, "Sede", v.ubicazione);
    if (it.identificativo) dt(dl, "Impianto", it.identificativo);
    dt(dl, "Tecnici", v.tecnico + (v.altri ? ", " + v.altri : ""));
    dt(dl, "Documento", it.documento);

    var k = conteggi(it);
    el("k-c").textContent = k.C; el("k-na").textContent = k.NA; el("k-ne").textContent = k.NE; el("k-nc").textContent = k.NC;

    var modificabile = !chiuso && !firmato;
    el("aiuto-tocca").textContent = chiuso ? "" : (firmato
      ? "Le voci non si possono più cambiare dopo la firma. Per correggere usa «Rifai le firme»."
      : "Tocca una voce per correggerla.");
    var corpo = el("doc-voci"); corpo.innerHTML = "";
    it.risposte.forEach(function (r, i) {
      var tr = document.createElement("tr");
      if (r.e === "NC") tr.className = "nc";
      if (modificabile) tr.className += " tocca";
      var tn = document.createElement("td"); tn.className = "n"; tn.textContent = i + 1;
      var tv = document.createElement("td"); tv.textContent = l.voci[i].split(" — ")[0];
      if (r.nota) { var nn = document.createElement("div"); nn.className = "nota"; nn.textContent = r.nota; tv.appendChild(nn); }
      var te = document.createElement("td"); te.className = "e";
      var cod = r.e === "NC" && r.rnc ? "RNC" : r.e;
      var pill = document.createElement("span"); pill.className = "pillola " + cod; pill.textContent = cod;
      te.appendChild(pill);
      tr.appendChild(tn); tr.appendChild(tv); tr.appendChild(te);
      if (modificabile) tr.addEventListener("click", function () {
        salvaNoteDocumento(); it.indice = i; stato.daDocumento = true; mostraVoce();
      });
      corpo.appendChild(tr);
    });

    el("campo-note-generali").value = it.noteGenerali || "";
    el("campo-note-generali").disabled = !modificabile;
    el("nome-tecnico-firma").textContent = v.tecnico;
    el("doc-data-firme").textContent = PdfChecklist.data(it.firme.data_verifica || new Date().toISOString());
    if (stato.docAperto !== it.id) {
      // cambio di intervento: riquadri firma puliti
      stato.docAperto = it.id;
      FIRME.tecnico.cancella(); FIRME.cliente.cancella();
      el("campo-firmatario").value = it.firme.firmatario || "";
    }
    aggiornaFirme();
    avanzamento(100);
    mostra("s-documento");
    FIRME.tecnico.prepara(); FIRME.cliente.prepara();
    if (it.firme.tecnico) FIRME.tecnico.mostraImmagine(it.firme.tecnico.src);
    if (it.firme.cliente) FIRME.cliente.mostraImmagine(it.firme.cliente.src);
  }
  function salvaNoteDocumento() {
    if (salvaNoteDocumentoSospeso || !stato.it || stato.it.stato === "chiuso") return;
    stato.it.noteGenerali = el("campo-note-generali").value;
    salvaVisita();
  }

  /* stato dei due riquadri: prima il tecnico, poi il cliente, poi il PDF */
  function aggiornaFirme() {
    var it = stato.it, f = it.firme, chiuso = it.stato === "chiuso";
    var tecOk = !!(f.tecnico && f.tecnico.src);
    var cliOk = tecOk && (f.cliente_assente || !!(f.cliente && f.cliente.src));

    el("blocco-tecnico").classList.toggle("fatto", tecOk);
    el("azioni-tecnico").classList.toggle("nascosto", tecOk);
    FIRME.tecnico.blocca(tecOk);
    el("ok-tecnico").classList.toggle("nascosto", !tecOk);
    if (tecOk) el("ok-tecnico").textContent = "✓ Firma del tecnico acquisita · " + PdfChecklist.data(f.tecnico.firmato_il, true);

    el("blocco-cliente").classList.toggle("spento", !tecOk);
    el("blocco-cliente").classList.toggle("fatto", cliOk);
    el("azioni-cliente").classList.toggle("nascosto", cliOk);
    el("riga-no-cliente").classList.toggle("nascosto", cliOk);
    el("area-firma-cliente").classList.toggle("nascosto", cliOk && f.cliente_assente);
    el("campo-firmatario").disabled = cliOk;
    if (cliOk) el("campo-firmatario").value = f.firmatario || "";
    el("spunta-no-cliente").checked = !!f.cliente_assente;
    FIRME.cliente.blocca(cliOk);
    el("ok-cliente").classList.toggle("nascosto", !cliOk);
    if (cliOk) el("ok-cliente").textContent = f.cliente_assente
      ? "Cliente non presente alla firma"
      : "✓ Firma di " + f.firmatario + " acquisita · " + PdfChecklist.data(f.cliente.firmato_il, true);

    el("riga-rifai-firme").classList.toggle("nascosto", !tecOk || chiuso);
    el("btn-crea-pdf").disabled = !cliOk || chiuso;
    el("btn-crea-pdf").classList.toggle("nascosto", chiuso);
    el("aiuto-pdf").classList.toggle("nascosto", chiuso);
    el("aiuto-pdf").textContent = cliOk
      ? "Dopo la creazione il documento non si può più modificare."
      : "Disponibile dopo la firma del tecnico e del cliente. Dopo la creazione il documento non si può più modificare.";
    el("box-pdf").classList.toggle("nascosto", !chiuso);
    if (chiuso) {
      el("testo-pdf").textContent = "Creato il " + PdfChecklist.data(it.chiuso_il, true) + ". " +
        (it.inviato ? "Inviato all'ufficio." : configurata() ? "In invio all'ufficio (parte da solo appena c'è linea)." : "Salvato sul dispositivo.");
      el("btn-condividi-pdf").classList.toggle("nascosto", !puoCondividere());
    }
  }

  function confermaFirmaTecnico() {
    if (FIRME.tecnico.vuota()) { alert("Il tecnico responsabile deve firmare nel riquadro."); return; }
    salvaNoteDocumento();
    var adesso = new Date().toISOString();
    stato.it.firme.tecnico = FIRME.tecnico.immagine(adesso);
    stato.it.firme.data_verifica = adesso;
    salvaVisita();
    mostraDocumento();
    setTimeout(function () { el("blocco-cliente").scrollIntoView({ behavior: "smooth", block: "start" }); }, 150);
  }
  function confermaFirmaCliente() {
    var f = stato.it.firme;
    if (el("spunta-no-cliente").checked) {
      if (!confirm("Confermi che il cliente non è presente per la firma? Sul PDF resterà scritto.")) return;
      f.cliente_assente = true; f.cliente = null; f.firmatario = "";
    } else {
      var nome = el("campo-firmatario").value.trim().replace(/\s+/g, " ");
      if (nome.length < 3) { alert("Scrivi nome e cognome di chi firma per il cliente."); el("campo-firmatario").focus(); return; }
      if (FIRME.cliente.vuota()) { alert("Il cliente deve firmare nel riquadro."); return; }
      f.cliente_assente = false; f.firmatario = nome;
      f.cliente = FIRME.cliente.immagine(new Date().toISOString());
    }
    salvaVisita();
    aggiornaFirme();
    setTimeout(function () { el("btn-crea-pdf").scrollIntoView({ behavior: "smooth", block: "center" }); }, 150);
  }
  function rifaiFirme() {
    if (!confirm("Cancellare le firme del tecnico e del cliente? Potrai correggere le voci e firmare di nuovo.")) return;
    stato.it.firme = {};
    stato.docAperto = null;
    FIRME.tecnico.cancella(); FIRME.cliente.cancella();
    el("campo-firmatario").value = "";
    salvaVisita();
    mostraDocumento();
  }

  // ---------- PDF ----------
  function datiPdf() {
    // un documento chiuso usa i dati della visita "congelati" al momento della chiusura
    var v = stato.it.visita_al_pdf || stato.visita;
    return { azienda: stato.it.azienda_al_pdf || CFG.NOME_AZIENDA || "", visita: v, intervento: stato.it, lista: stato.lista };
  }
  function blobInBase64(blob) {
    return new Promise(function (ok, ko) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).split(",")[1]); };
      r.onerror = ko;
      r.readAsDataURL(blob);
    });
  }
  function creaPdfDefinitivo() {
    var it = stato.it;
    if (!confirm("Creare il PDF definitivo? Dopo non sarà più possibile modificare voci, note e firme.")) return;
    var bottone = el("btn-crea-pdf");
    bottone.disabled = true; bottone.textContent = "Creazione PDF…";
    var blob;
    try {
      it.chiuso_il = new Date().toISOString();
      it.visita_al_pdf = { cliente: stato.visita.cliente, ubicazione: stato.visita.ubicazione, altri: stato.visita.altri, tecnico: stato.visita.tecnico,
                           contratti: stato.visita.contratti || [] };
      it.azienda_al_pdf = CFG.NOME_AZIENDA || "";
      blob = PdfChecklist.crea(datiPdf());
    } catch (e) {
      it.chiuso_il = null; it.visita_al_pdf = null;
      bottone.disabled = false; bottone.textContent = "Crea PDF definitivo";
      alert("Non sono riuscito a creare il PDF: " + e.message);
      return;
    }
    it.stato = "chiuso";
    salvaVisita();
    segnaFattoNelPiano(it);
    bottone.textContent = "Crea PDF definitivo";
    ultimoPdf = { id: it.id, blob: blob };
    mostraDocumento();

    // invio all'ufficio con il PDF allegato
    var v = stato.visita, l = stato.lista;
    blobInBase64(blob).then(function (b64) {
      var pacco = {
        codice: CFG.CODICE_APP, uuid: it.id, documento: it.documento, visita_id: v.id,
        dispositivo: leggi(CHIAVI.dispositivo, ""),
        tecnico: v.tecnico, altri_tecnici: v.altri, cliente: v.cliente, ubicazione: v.ubicazione,
        identificativo: it.identificativo,
        checklist: { id: l.id, codice: l.codice, nome: l.nome, modulo: l.modulo, titolo_modulo: l.titolo_modulo, norma: l.norma, versione: l.versione },
        iniziato_il: it.creato_il, compilato_il: it.firme.data_verifica || it.chiuso_il, chiuso_il: it.chiuso_il,
        conteggi: conteggi(it),
        esiti: it.risposte.map(function (r, i) { return { n: i + 1, voce: l.voci[i], esito: r.e, nota: r.nota, rnc: r.e === "NC" && r.rnc }; }),
        note_generali: (it.noteGenerali || "").trim(),
        cliente_assente: !!it.firme.cliente_assente, firmatario_cliente: it.firme.firmatario || "",
        pdf_nome: PdfChecklist.nomeFile(datiPdf()), pdf: b64,
        contratti: v.contratti || [],
        piano: it.pianoRef ? { id: it.pianoRef.id, dispositivo: it.pianoRef.dispositivo, lista: it.pianoRef.lista } : null
      };
      var c = coda(); c.push(pacco);
      if (!scrivi(CHIAVI.coda, c)) {
        alert("Memoria piena: il PDF è creato ma non è stato messo in coda di invio. Scaricalo e invialo a mano, poi libera spazio.");
        return;
      }
      aggiornaAvvisoCoda();
      return svuotaCoda().then(function () {
        if (stato.it && stato.it.id === it.id && !el("s-documento").classList.contains("nascosto")) aggiornaFirme();
      });
    });
  }

  var ultimoPdf = null;
  function pdfCorrente() {
    if (ultimoPdf && ultimoPdf.id === stato.it.id) return ultimoPdf.blob;
    // stessi dati congelati: il PDF rigenerato e' identico nel contenuto
    var b = PdfChecklist.crea(datiPdf());
    ultimoPdf = { id: stato.it.id, blob: b };
    return b;
  }
  function puoCondividere() {
    try {
      return !!(navigator.canShare && navigator.canShare({ files: [new File(["x"], "x.pdf", { type: "application/pdf" })] }));
    } catch (e) { return false; }
  }
  function scaricaPdf() {
    var blob = pdfCorrente(), nome = PdfChecklist.nomeFile(datiPdf());
    if (window.salvaFileEsterno) { window.salvaFileEsterno(blob, nome); return; }
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = nome; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  function condividiPdf() {
    var blob = pdfCorrente(), nome = PdfChecklist.nomeFile(datiPdf());
    var f = new File([blob], nome, { type: "application/pdf" });
    navigator.share({ files: [f], title: nome }).catch(function () {});
  }

  // ---------- firma con penna digitale (o dito) ----------
  function Firma(idBox) {
    var box = el(idBox), canvas = box.querySelector("canvas"), vuota = box.querySelector(".vuota");
    var ctx = canvas.getContext("2d"), disegnata = false, attivo = null, ultimo = null, bloccata = false, penna = false;
    var S = 2;

    function stile() { ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0f1d3a"; ctx.fillStyle = "#0f1d3a"; }
    function prepara() {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w) return;
      var W = Math.round(w * S), H = Math.round(h * S);
      if (canvas.width === W && canvas.height === H) return;
      var copia = disegnata ? canvas.toDataURL() : null;
      canvas.width = W; canvas.height = H;
      ctx.setTransform(S, 0, 0, S, 0, 0); stile();
      if (copia) mostraImmagine(copia);
    }
    function punto(ev) {
      var r = canvas.getBoundingClientRect();
      // la penna da' la pressione: tratto piu' naturale; dito e mouse a spessore fisso
      var p = ev.pointerType === "pen" && ev.pressure > 0 ? ev.pressure : 0.5;
      return { x: ev.clientX - r.left, y: ev.clientY - r.top, w: 1.2 + p * 2.6 };
    }
    canvas.addEventListener("pointerdown", function (ev) {
      if (bloccata) return;
      if (ev.pointerType === "pen") penna = true;
      if (penna && ev.pointerType === "touch") return;   // palmo appoggiato mentre si usa la penna
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
      attivo = ev.pointerId; ultimo = punto(ev);
      ctx.beginPath(); ctx.arc(ultimo.x, ultimo.y, ultimo.w / 2, 0, Math.PI * 2); ctx.fill();
      if (!disegnata) { disegnata = true; vuota.classList.add("nascosto"); }
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (attivo !== ev.pointerId || bloccata) return;
      ev.preventDefault();
      var eventi = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
      if (!eventi.length) eventi = [ev];
      eventi.forEach(function (e) {
        var p = punto(e);
        ctx.lineWidth = (ultimo.w + p.w) / 2;
        ctx.beginPath(); ctx.moveTo(ultimo.x, ultimo.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        ultimo = p;
      });
    });
    ["pointerup", "pointercancel"].forEach(function (t) {
      canvas.addEventListener(t, function (ev) { if (attivo === ev.pointerId) attivo = null; });
    });
    function cancella() {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.restore();
      disegnata = false; vuota.classList.remove("nascosto");
    }
    function mostraImmagine(src) {
      var img = new Image();
      img.onload = function () {
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
        var r = Math.min(canvas.width / img.width, canvas.height / img.height);
        ctx.drawImage(img, (canvas.width - img.width * r) / 2, (canvas.height - img.height * r) / 2, img.width * r, img.height * r);
        ctx.restore();
      };
      img.src = src;
      disegnata = true; vuota.classList.add("nascosto");
    }
    /* ritaglia lo spazio vuoto attorno alla firma e la salva su fondo bianco */
    function immagine(quando) {
      var w = canvas.width, h = canvas.height, d = ctx.getImageData(0, 0, w, h).data;
      var x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (var y = 0; y < h; y += 2) for (var x = 0; x < w; x += 2) {
        if (d[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      var m = 16; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w, x1 + m); y1 = Math.min(h, y1 + m);
      var cw = Math.max(1, x1 - x0), ch = Math.max(1, y1 - y0);
      var scala = Math.min(1, 900 / cw);
      var out = document.createElement("canvas");
      out.width = Math.round(cw * scala); out.height = Math.round(ch * scala);
      var c = out.getContext("2d");
      c.fillStyle = "#fff"; c.fillRect(0, 0, out.width, out.height);
      c.drawImage(canvas, x0, y0, cw, ch, 0, 0, out.width, out.height);
      return { src: out.toDataURL("image/png"), w: out.width, h: out.height, firmato_il: quando };
    }
    function blocca(si) { bloccata = si; box.classList.toggle("bloccata", si); }
    return { prepara: prepara, cancella: cancella, immagine: immagine, blocca: blocca, mostraImmagine: mostraImmagine,
             vuota: function () { return !disegnata; } };
  }
  var FIRME = { tecnico: Firma("firma-tecnico"), cliente: Firma("firma-cliente") };


  // ---------- piani di lavoro assegnati dall'ufficio ----------
  function piani() { var p = leggi(CHIAVI.piani, []); return Array.isArray(p) ? p : []; }
  function trovaPiano(id) { return piani().filter(function (p) { return p.id === id; })[0] || null; }
  function salvaPiano(p) { scrivi(CHIAVI.piani, piani().map(function (x) { return x.id === p.id ? p : x; })); }
  function pianoCorrente() { return stato.visita && stato.visita.pianoId ? trovaPiano(stato.visita.pianoId) : null; }

  /* scarica i piani del tecnico; le attivita' gia' chiuse qui ma non ancora
     registrate in ufficio (coda offline) restano chiuse */
  function scaricaPiani() {
    if (!configurata() || !stato.tecnico) return Promise.resolve(piani());
    var url = CFG.URL_SCRIPT + "?azione=piani&codice=" + encodeURIComponent(CFG.CODICE_APP) +
              "&tecnico=" + encodeURIComponent(stato.tecnico) + "&t=" + Date.now();
    return fetch(url, { method: "GET", redirect: "follow" })
      .then(function (r) { if (!r.ok) throw new Error("risposta " + r.status); return r.json(); })
      .then(function (d) {
        if (!d || d.ok !== true) throw new Error((d && d.errore) || "rifiutata");
        var locali = {}; piani().forEach(function (p) { locali[p.id] = p; });
        var nuovi = (d.piani || []).map(function (p) {
          var l = locali[p.id];
          if (l) {
            var fatte = {};
            ogniDispositivo(l, function (dev) { dev.attivita.forEach(function (a) { if (a.stato === "fatto") fatte[dev.id + "|" + a.listaId] = a; }); });
            ogniDispositivo(p, function (dev) { dev.attivita.forEach(function (a, i) { var f = fatte[dev.id + "|" + a.listaId]; if (f && a.stato !== "fatto") dev.attivita[i] = f; }); });
            p.modifiche_locali = (l.modifiche_locali || []).filter(function (m) { return inCoda(m.uuid); });
          }
          return p;
        });
        // il piano della visita aperta resta disponibile anche se l'ufficio lo ha chiuso
        var aperto = stato.visita && stato.visita.pianoId;
        if (aperto && !nuovi.some(function (p) { return p.id === aperto; }) && locali[aperto]) nuovi.push(locali[aperto]);
        scrivi(CHIAVI.piani, nuovi);
        return nuovi;
      });
  }
  function inCoda(uuid) { return coda().some(function (p) { return p.uuid === uuid; }); }
  function ogniDispositivo(p, fn) { (p.sezioni || []).forEach(function (s) { (s.dispositivi || []).forEach(function (d) { fn(d, s); }); }); }
  function dispCompletato(d) { return d.attivita.length > 0 && d.attivita.every(function (a) { return a.stato === "fatto"; }); }
  function contaPiano(p) {
    var k = { tot: 0, fatti: 0 };
    ogniDispositivo(p, function (d) { if (!d.attivita.length) return; k.tot++; if (dispCompletato(d)) k.fatti++; });
    return k;
  }
  function nomeDispositivo(d) {
    return ["N. " + (d.n || "s/n"), d.campi["Matricola"] ? "matr. " + d.campi["Matricola"] : "", d.campi["Ubicazione"]].filter(Boolean).join(" · ");
  }
  function riassuntoDisp(d) {
    var c = d.campi;
    return [c["Carica Est."], c["Peso"] ? c["Peso"] + (/CO2|POLVERE/i.test(c["Carica Est."] || "") ? " kg" : "") : "", c["Tipo"], c["REI"] ? "REI " + c["REI"] : "", c["Anno"]].filter(Boolean).join(" · ");
  }
  function nomeBreveLista(id) { var l = trovaLista(id); return l ? (l.sottotipo || l.nome) : id; }

  function disegnaPianiHome() {
    var box = el("piani-assegnati"), lista = piani().filter(function (p) { var k = contaPiano(p); return k.fatti < k.tot || !k.tot; });
    box.innerHTML = "";
    if (!lista.length) return;
    var h = document.createElement("h2"); h.textContent = "Piani di lavoro assegnati"; box.appendChild(h);
    var p0 = document.createElement("p"); p0.className = "sotto"; p0.textContent = "Inviati dall'ufficio. Tocca un piano per iniziare la visita."; box.appendChild(p0);
    lista.forEach(function (p) {
      var k = contaPiano(p);
      var b = document.createElement("button"); b.type = "button"; b.className = "piano-card";
      var c = document.createElement("div"); c.className = "cl"; c.textContent = p.cliente.nome;
      var l = document.createElement("div"); l.className = "lu"; l.textContent = p.luogo;
      var pr = document.createElement("div"); pr.className = "pr";
      pr.innerHTML = "<span></span><div class='barra'><div></div></div><span></span>";
      pr.children[0].textContent = "Contratto " + p.contratti.join(", ");
      pr.children[1].firstChild.style.width = (k.tot ? Math.round(k.fatti / k.tot * 100) : 0) + "%";
      pr.children[2].textContent = k.fatti + " di " + k.tot + " dispositivi";
      b.appendChild(c); b.appendChild(l); b.appendChild(pr);
      b.addEventListener("click", function () { apriPiano(p.id); });
      box.appendChild(b);
    });
    var sep = document.createElement("div"); sep.style.cssText = "border-top:1.5px solid var(--bordo);margin:18px 0"; box.appendChild(sep);
  }

  function apriPiano(id) {
    var p = trovaPiano(id);
    if (!p) return;
    stato.visita = { id: idCasuale(), tecnico: stato.tecnico, aperta_il: new Date().toISOString(), interventi: [],
      cliente: p.cliente.nome, ubicazione: p.luogo, altri: "", pianoId: p.id, contratti: p.contratti };
    salvaVisita();
    disegnaVisita();
  }

  function disegnaBloccoPiano() {
    var p = pianoCorrente(), box = el("blocco-piano");
    box.classList.toggle("nascosto", !p);
    el("tit-menu").textContent = p ? "Altri interventi" : "Menù principale";
    el("sotto-menu").textContent = p ? "Interventi non previsti dal piano di lavoro." : "Scegli il tipo di intervento da aggiungere alla visita.";
    if (!p) return;
    box.innerHTML = "";
    var t = document.createElement("div"); t.className = "piano-testa";
    var c = p.cliente;
    t.innerHTML = "<div class='etc'>Piano di lavoro</div><div class='contr'></div><div class='dati-cli sotto' style='margin:8px 0 0;font-size:14px'></div>";
    t.querySelector(".contr").innerHTML = p.contratti.map(function () { return "<span class='chip-c'></span>"; }).join("");
    Array.prototype.forEach.call(t.querySelectorAll(".chip-c"), function (x, i) { x.textContent = "Contratto " + p.contratti[i]; });
    t.querySelector(".dati-cli").textContent = "Cliente: " + [c.nome, c.indirizzo, [c.cap, c.citta, c.provincia].filter(Boolean).join(" ")].filter(Boolean).join(" — ") +
      (c.telefono ? " · tel. " + c.telefono : "") + (p.registro ? " · compilazione registro: " + p.registro : "");
    if (p.note && p.note.length) { var n = document.createElement("div"); n.className = "nota-piano"; n.textContent = p.note.join("\n\n"); t.appendChild(n); }
    if (p.lavorazioni && p.lavorazioni.length) {
      var lv = document.createElement("div"); lv.className = "lav-piano";
      lv.innerHTML = "<b>Lavorazioni richieste</b><ul style='margin:4px 0 0;padding-left:18px'></ul>";
      p.lavorazioni.forEach(function (l) {
        var li = document.createElement("li");
        li.textContent = l.quant + " × " + l.codice + " — " + l.descrizione + (l.dispositivi.length ? " → " + l.dispositivi.join("; ") : "");
        lv.querySelector("ul").appendChild(li);
      });
      t.appendChild(lv);
    }
    box.appendChild(t);

    var k = contaPiano(p);
    var titolo = document.createElement("h2"); titolo.className = "tit-menu";
    titolo.textContent = k.fatti >= k.tot && k.tot ? "Tutti i dispositivi sono completati" : "Dispositivi da manutenere (" + (k.tot - k.fatti) + " di " + k.tot + ")";
    box.appendChild(titolo);
    var fatti = [];
    (p.sezioni || []).forEach(function (s) {
      var daFare = s.dispositivi.filter(function (d) { if (!d.attivita.length) return false; if (dispCompletato(d)) { fatti.push([s, d]); return false; } return true; });
      var senza = s.dispositivi.filter(function (d) { return !d.attivita.length; }).length;
      if (!daFare.length && !senza) return;
      var g = document.createElement("div"); g.className = "gruppo-disp";
      g.innerHTML = "<span class='sg'></span><span></span>";
      g.children[0].textContent = s.sigla; g.children[1].textContent = (s.descrizione || s.sigla) + " · contratto " + s.contratto;
      box.appendChild(g);
      daFare.forEach(function (d) { box.appendChild(bottoneDisp(s, d)); });
      if (senza) {
        var av = document.createElement("div"); av.className = "avviso attesa";
        av.textContent = senza + (senza === 1 ? " dispositivo" : " dispositivi") + " senza check list collegata: segui le indicazioni dell'ufficio.";
        box.appendChild(av);
      }
    });
    if (fatti.length) {
      var det = document.createElement("details"); det.className = "completati";
      var sm = document.createElement("summary"); sm.textContent = "Completati (" + fatti.length + ")"; det.appendChild(sm);
      fatti.forEach(function (x) { det.appendChild(bottoneDisp(x[0], x[1])); });
      box.appendChild(det);
    }
    var agg = document.createElement("button"); agg.type = "button"; agg.className = "link"; agg.textContent = "Aggiorna il piano dall'ufficio";
    agg.style.marginBottom = "18px";
    agg.addEventListener("click", function () {
      scaricaPiani().then(function () { disegnaVisita(); }).catch(function () { alert("Nessun collegamento con l'ufficio."); });
    });
    box.appendChild(agg);
  }
  function interventoDi(dev, listaId) {
    return (stato.visita.interventi || []).filter(function (it) {
      return it.pianoRef && it.pianoRef.dispositivo === dev.id && it.listaId === listaId;
    })[0] || null;
  }
  function bottoneDisp(s, d) {
    var b = document.createElement("button"); b.type = "button"; b.className = "disp" + (dispCompletato(d) ? " fatto" : "");
    var ic = document.createElement("span"); ic.className = "ico-piccola"; ic.innerHTML = icona(iconaLista(s.listaId || ""));
    var info = document.createElement("div"); info.className = "info";
    var t = document.createElement("div"); t.className = "tit"; t.textContent = nomeDispositivo(d);
    var sb = document.createElement("div"); sb.className = "sub"; sb.textContent = riassuntoDisp(d);
    info.appendChild(t); info.appendChild(sb);
    d.attivita.forEach(function (a) {
      var ch = document.createElement("span");
      var it = interventoDi(d, a.listaId);
      ch.className = "chip-att" + (a.stato === "fatto" ? " fatto" : it ? " corso" : "");
      ch.textContent = nomeBreveLista(a.listaId) + (it && a.stato !== "fatto" ? " · in corso" : "");
      info.appendChild(ch);
    });
    b.appendChild(ic); b.appendChild(info);
    b.addEventListener("click", function () { apriDispositivo(s.key, d.id); });
    return b;
  }

  // ---------- scheda del dispositivo ----------
  function trovaDisp(p, sezKey, devId) {
    var out = null;
    (p.sezioni || []).forEach(function (s) { if (s.key === sezKey) s.dispositivi.forEach(function (d) { if (d.id === devId) out = { s: s, d: d }; }); });
    return out;
  }
  function proposteDi(p, devId) {
    var m = {};
    (p.modifiche_in_attesa || []).concat(p.modifiche_locali || []).forEach(function (x) { if (x.dispositivo === devId) m[x.campo] = x.nuovo; });
    return m;
  }
  function campiDi(s, d) {
    var cs = (s.colonne || Object.keys(d.campi)).filter(function (c) { return c !== "N."; });
    if (cs.indexOf("Note") < 0) cs = cs.concat(["Note"]);
    return cs;
  }
  function valoreCampo(d, c) { return c === "Note" ? (d.note || "") : (d.campi[c] || ""); }

  function apriDispositivo(sezKey, devId) {
    var p = pianoCorrente(); if (!p) return;
    var x = trovaDisp(p, sezKey, devId); if (!x) return;
    stato.disp = { sezKey: sezKey, devId: devId };
    el("disp-sezione").textContent = x.s.sigla + " · " + (x.s.descrizione || "") + " · contratto " + x.s.contratto;
    el("disp-nome").textContent = nomeDispositivo(x.d);
    el("disp-cliente").textContent = p.luogo;
    var box = el("disp-attivita"); box.innerHTML = "";
    if (!x.d.attivita.length) box.innerHTML = "<div class='avviso attesa'>Nessuna check list collegata a questo dispositivo.</div>";
    x.d.attivita.forEach(function (a) {
      var it = interventoDi(x.d, a.listaId), l = trovaLista(a.listaId);
      var b = document.createElement("button"); b.type = "button"; b.className = "att-btn" + (a.stato === "fatto" ? " fatto" : "");
      var ic = document.createElement("span"); ic.className = "ico-piccola"; ic.innerHTML = icona(iconaLista(a.listaId));
      var info = document.createElement("div"); info.className = "info";
      var t = document.createElement("div"); t.className = "tit"; t.textContent = l ? l.nome : a.listaId;
      var sb = document.createElement("div"); sb.className = "sub";
      if (a.stato === "fatto") sb.textContent = "Completata" + (a.documento ? " · doc. " + a.documento : "");
      else if (it) sb.textContent = "In corso: " + it.risposte.filter(function (r) { return r.e; }).length + " di " + it.risposte.length + " voci · tocca per riprendere";
      else sb.textContent = (l ? l.voci.length + " punti di controllo" : "") + (a.motivo && a.motivo !== "periodico" ? " · richiesta: " + a.motivo : "") + " · tocca per iniziare";
      info.appendChild(t); info.appendChild(sb);
      b.appendChild(ic); b.appendChild(info);
      b.addEventListener("click", function () {
        if (a.stato === "fatto" && !it) { alert("Check list già completata e inviata all'ufficio."); return; }
        avviaAttivita(p, x.s, x.d, a);
      });
      box.appendChild(b);
    });
    var prop = proposteDi(p, devId);
    var dl = el("disp-dati"); dl.innerHTML = "";
    campiDi(x.s, x.d).forEach(function (c) {
      var v = valoreCampo(x.d, c);
      if (!v && prop[c] === undefined) return;
      var a = document.createElement("dt"); a.textContent = c;
      var b2 = document.createElement("dd"); b2.textContent = v || "—";
      if (prop[c] !== undefined) { var at = document.createElement("span"); at.className = "attesa"; at.textContent = "proposto: " + (prop[c] || "(vuoto)") + " · in attesa di approvazione"; b2.appendChild(at); }
      dl.appendChild(a); dl.appendChild(b2);
    });
    var nAtt = Object.keys(prop).length;
    el("disp-attesa").classList.toggle("nascosto", !nAtt);
    el("disp-attesa").textContent = nAtt ? nAtt + (nAtt === 1 ? " modifica in attesa" : " modifiche in attesa") + " di approvazione dell'ufficio." : "";
    avanzamento(0);
    mostra("s-dispositivo");
  }

  function avviaAttivita(p, s, d, a) {
    var it = interventoDi(d, a.listaId);
    if (it) { apriIntervento(it.id); return; }
    var l = trovaLista(a.listaId);
    if (!l) { alert("Check list non disponibile in questa versione della app: aggiorna la app."); return; }
    it = {
      id: idCasuale(), documento: numeroDocumento(), listaId: l.id, identificativo: nomeDispositivo(d),
      creato_il: new Date().toISOString(), stato: "compilazione", indice: 0,
      risposte: l.voci.map(function () { return { e: "", nota: "", rnc: false }; }),
      noteGenerali: "", firme: {}, pianoRef: { id: p.id, dispositivo: d.id, sezione: s.key, lista: l.id }
    };
    stato.visita.interventi.push(it);
    salvaVisita();
    stato.it = it; stato.lista = l; stato.daDocumento = false;
    mostraVoce();
  }

  /** a PDF creato: il dispositivo viene depennato anche senza linea */
  function segnaFattoNelPiano(it) {
    if (!it.pianoRef) return;
    var p = trovaPiano(it.pianoRef.id); if (!p) return;
    ogniDispositivo(p, function (d) {
      if (d.id !== it.pianoRef.dispositivo) return;
      d.attivita.forEach(function (a) {
        if (a.listaId === it.pianoRef.lista) { a.stato = "fatto"; a.documento = it.documento; a.fatto_il = it.chiuso_il; }
      });
    });
    salvaPiano(p);
  }

  // ---------- proposta di modifica dei dati ----------
  function apriModifica() {
    var p = pianoCorrente(), x = p && stato.disp && trovaDisp(p, stato.disp.sezKey, stato.disp.devId);
    if (!x) return;
    el("mod-nome").textContent = nomeDispositivo(x.d) + " — " + p.cliente.nome;
    var box = el("mod-campi"); box.innerHTML = "";
    var prop = proposteDi(p, x.d.id);
    campiDi(x.s, x.d).forEach(function (c, i) {
      var w = document.createElement("div"); w.className = "campo-mod";
      var lab = document.createElement("label"); lab.textContent = c; lab.htmlFor = "mod-" + i;
      var inp = document.createElement(c === "Note" ? "textarea" : "input");
      if (c !== "Note") inp.type = "text";
      inp.id = "mod-" + i; inp.setAttribute("data-campo", c);
      inp.value = prop[c] !== undefined ? prop[c] : valoreCampo(x.d, c);
      inp.setAttribute("data-prima", valoreCampo(x.d, c));
      w.appendChild(lab); w.appendChild(inp);
      if (prop[c] !== undefined) { var pr = document.createElement("div"); pr.className = "prima"; pr.textContent = "Valore attuale: " + (valoreCampo(x.d, c) || "(vuoto)") + " · modifica già in attesa"; w.appendChild(pr); }
      box.appendChild(w);
    });
    mostra("s-modifica");
  }
  function proponiModifiche() {
    var p = pianoCorrente(), x = p && stato.disp && trovaDisp(p, stato.disp.sezKey, stato.disp.devId);
    if (!x) return;
    var prop = proposteDi(p, x.d.id), mod = [];
    Array.prototype.forEach.call(el("mod-campi").querySelectorAll("[data-campo]"), function (inp) {
      var c = inp.getAttribute("data-campo"), prima = inp.getAttribute("data-prima"), nuovo = inp.value.trim();
      var riferimento = prop[c] !== undefined ? prop[c] : prima;
      if (nuovo !== String(riferimento).trim()) mod.push({ campo: c, vecchio: prima, nuovo: nuovo });
    });
    if (!mod.length) { alert("Non hai cambiato nessun dato."); return; }
    var riepilogo = mod.map(function (m) { return m.campo + ": " + (m.vecchio || "(vuoto)") + " → " + (m.nuovo || "(vuoto)"); }).join("\n");
    if (!confirm("Proporre all'ufficio queste modifiche?\n\n" + riepilogo + "\n\nI dati cambiano solo dopo l'approvazione dell'ufficio.")) return;
    var uuid = idCasuale();
    var pacco = { codice: CFG.CODICE_APP, azione: "modifica", uuid: uuid, tecnico: stato.tecnico, cliente: p.cliente.nome,
      piano: { id: p.id, dispositivo: x.d.id }, dispositivo_nome: x.s.sigla + " " + nomeDispositivo(x.d), modifiche: mod };
    var c = coda(); c.push(pacco);
    if (!scrivi(CHIAVI.coda, c)) { alert("Memoria piena: modifica non salvata."); return; }
    p.modifiche_locali = (p.modifiche_locali || []).concat(mod.map(function (m) { return { uuid: uuid, dispositivo: x.d.id, campo: m.campo, nuovo: m.nuovo }; }));
    salvaPiano(p);
    aggiornaAvvisoCoda();
    svuotaCoda();
    apriDispositivo(stato.disp.sezKey, stato.disp.devId);
  }

  // ---------- impostazioni ----------
  var tornaDa = "s-home";
  function apriImpostazioni() {
    tornaDa = stato.visita ? "s-visita" : "s-home";
    el("campo-nome-mod").value = stato.tecnico;
    el("stato-collegamento").textContent = "Controllo in corso…";
    mostra("s-impostazioni");
    scaricaClienti()
      .then(function () {
        el("stato-collegamento").textContent = "Collegato all'ufficio. Clienti in elenco: " +
          (leggi(CHIAVI.clienti, []) || []).length + ". Documenti in attesa di invio: " + coda().length + ".";
      })
      .catch(function () {
        el("stato-collegamento").textContent = "Nessun collegamento all'ufficio. Documenti in attesa di invio: " + coda().length + ".";
      });
  }
  function chiudiImpostazioni() { if (stato.visita) disegnaVisita(); else preparaHome(); }

  // ---------- eventi ----------
  el("btn-registra").addEventListener("click", function () {
    if (!registraTecnico(el("campo-nome").value)) return;
    preparaHome();
    Promise.all([scaricaClienti().catch(function () {}), scaricaPiani().catch(function () {})]).then(function () {
      if (!el("s-home").classList.contains("nascosto") && !el("campo-cliente").value) preparaHome();
    });
  });
  el("campo-nome").addEventListener("keydown", function (ev) { if (ev.key === "Enter") el("btn-registra").click(); });
  el("campo-cliente").addEventListener("change", aggiornaCampoCliente);
  el("btn-apri-visita").addEventListener("click", apriVisita);
  el("btn-chiudi-visita").addEventListener("click", chiudiVisita);
  el("btn-modifica-visita").addEventListener("click", function () { preparaHome(true); });
  el("btn-inizia").addEventListener("click", iniziaIntervento);
  el("btn-torna-sezione").addEventListener("click", function () {
    var m = stato.nuovaLista && vocePerLista(stato.nuovaLista.id);
    if (m) apriSezione(m); else tornaAlMenu();
  });
  Array.prototype.forEach.call(document.querySelectorAll(".torna-menu, .torna-menu-grande"), function (b) {
    b.addEventListener("click", tornaAlMenu);
  });

  Array.prototype.forEach.call(document.querySelectorAll(".scelta"), function (b) {
    b.addEventListener("click", function () { scegli(b.getAttribute("data-e")); });
  });
  el("btn-agg-nota").addEventListener("click", function () {
    el("btn-agg-nota").classList.add("nascosto");
    el("campo-nota-voce").classList.remove("nascosto");
    el("campo-nota-voce").focus();
  });
  el("btn-indietro").addEventListener("click", function () {
    if (stato.it.indice > 0) { stato.daDocumento = false; stato.it.indice--; mostraVoce(); }
  });
  el("btn-al-documento").addEventListener("click", function () { stato.daDocumento = false; mostraDocumento(); });
  el("btn-elimina-intervento").addEventListener("click", function () {
    if (!stato.it || stato.it.stato === "chiuso") return;
    if (!confirm("Eliminare questo intervento? Le voci compilate andranno perse.")) return;
    var id = stato.it.id;
    stato.visita.interventi = stato.visita.interventi.filter(function (x) { return x.id !== id; });
    salvaVisita(); disegnaVisita();
  });
  el("btn-conferma-nc").addEventListener("click", confermaNC);
  el("btn-annulla-nc").addEventListener("click", function () { mostraVoce(); });

  el("campo-note-generali").addEventListener("input", function () { if (stato.it) stato.it.noteGenerali = this.value; });
  el("campo-note-generali").addEventListener("change", salvaNoteDocumento);
  el("btn-conferma-tecnico").addEventListener("click", confermaFirmaTecnico);
  el("btn-conferma-cliente").addEventListener("click", confermaFirmaCliente);
  el("btn-rifai-firme").addEventListener("click", rifaiFirme);
  el("spunta-no-cliente").addEventListener("change", function () {
    el("area-firma-cliente").classList.toggle("nascosto", this.checked);
    if (!this.checked) FIRME.cliente.prepara();
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-cancella]"), function (b) {
    b.addEventListener("click", function () { FIRME[b.getAttribute("data-cancella")].cancella(); });
  });
  el("btn-crea-pdf").addEventListener("click", creaPdfDefinitivo);
  el("btn-scarica-pdf").addEventListener("click", scaricaPdf);
  el("btn-condividi-pdf").addEventListener("click", condividiPdf);

  el("btn-modifica-dati").addEventListener("click", function () { apriModifica(); });
  el("btn-proponi").addEventListener("click", proponiModifiche);
  el("btn-annulla-mod").addEventListener("click", function () { apriDispositivo(stato.disp.sezKey, stato.disp.devId); });
  el("btn-impostazioni").addEventListener("click", function () { apriImpostazioni(); });
  el("btn-chiudi-impostazioni").addEventListener("click", chiudiImpostazioni);
  el("btn-salva-nome").addEventListener("click", function () {
    if (registraTecnico(el("campo-nome-mod").value)) { alert("Nominativo aggiornato."); chiudiImpostazioni(); }
  });
  el("btn-aggiorna").addEventListener("click", function () {
    Promise.all([scaricaClienti(), scaricaPiani()])
      .then(function (r) { alert("Aggiornati: elenco clienti e piani di lavoro (" + r[1].length + " assegnati)."); chiudiImpostazioni(); })
      .catch(function () { alert("Non riesco a collegarmi all'ufficio. Controlla la linea e riprova."); });
  });
  el("btn-invia-coda").addEventListener("click", function () {
    if (!coda().length) { alert("Nessun documento in attesa."); return; }
    svuotaCoda().then(function (n) {
      alert(n ? "Documenti inviati: " + n + "." : "Invio non riuscito: nessun collegamento.");
      apriImpostazioni();
    });
  });
  window.addEventListener("online", function () { svuotaCoda().then(scaricaPiani).catch(function () {}); });
  window.addEventListener("pagehide", function () { salvaNoteDocumento(); salvaVisita(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) { salvaNoteDocumento(); salvaVisita(); } });
  window.addEventListener("resize", function () {
    if (!el("s-documento").classList.contains("nascosto")) { FIRME.tecnico.prepara(); FIRME.cliente.prepara(); }
  });


  // ---------- Indietro: schermata precedente senza salvare ----------
  /* Ogni schermata mostrata viene ricordata insieme ai dati com'erano quando
     ci si e' entrati. "Indietro" rimette quei dati (annulla cio' che e' stato
     fatto nella schermata corrente) e riapre la schermata precedente.
     Un PDF gia' creato non si annulla: e' gia' partito verso l'ufficio. */
  var pila = [], tornando = false;
  function contesto() {
    return { itId: stato.it && stato.it.id, indice: stato.it ? stato.it.indice : null, disp: stato.disp,
             sezione: stato.sezione, nuovaLista: stato.nuovaLista, daDocumento: stato.daDocumento };
  }
  function ripristinaContesto(c) {
    stato.it = null; stato.lista = null;
    if (c.itId && stato.visita) stato.visita.interventi.forEach(function (x) { if (x.id === c.itId) stato.it = x; });
    if (stato.it) { stato.lista = trovaLista(stato.it.listaId); if (c.indice != null) stato.it.indice = c.indice; }
    stato.disp = c.disp; stato.sezione = c.sezione; stato.nuovaLista = c.nuovaLista; stato.daDocumento = c.daDocumento;
  }
  function chiusi(v) { return v ? v.interventi.filter(function (x) { return x.stato === "chiuso"; }).length : 0; }
  function traccia(id, fn) {
    return function () {
      var args = arguments, ris = fn.apply(this, args);
      if (el(id).classList.contains("nascosto")) return ris;   // la funzione ha mostrato un'altra schermata
      var voce = { id: id, fn: fn, args: args, ctx: contesto(), snap: stato.visita ? JSON.stringify(stato.visita) : null };
      if (id === "s-visita" || id === "s-home") pila = [voce];   // schermate di partenza: da qui non si torna indietro
      else if (!tornando) {
        var ult = pila[pila.length - 1];
        if (ult && ult.id === id && JSON.stringify(ult.ctx) === JSON.stringify(voce.ctx)) pila[pila.length - 1] = voce;
        else { pila.push(voce); if (pila.length > 300) pila.shift(); }
      }
      aggiornaIndietro();
      return ris;
    };
  }
  function aggiornaIndietro() {
    var vis = el("s-registrazione").classList.contains("nascosto") && pila.length > 1;
    el("btn-indietro-glob").classList.toggle("nascosto", !vis);
  }
  function indietroSenzaSalvare() {
    if (pila.length < 2) return;
    salvaNoteDocumentoSospeso = true;
    var cur = pila[pila.length - 1], prev = pila[pila.length - 2];
    var adesso = stato.visita ? JSON.stringify(stato.visita) : null;
    var modificato = cur.snap !== adesso;
    if (modificato && cur.snap && chiusi(stato.visita) > chiusi(JSON.parse(cur.snap))) modificato = false;   // PDF creato: non si torna indietro sui dati
    else if (modificato && !confirm("Tornare alla schermata precedente? Le modifiche fatte in questa schermata non verranno salvate.")) {
      salvaNoteDocumentoSospeso = false; return;
    }
    pila.pop();
    // tornando indietro dalla prima voce, un intervento appena creato e ancora vuoto si elimina
    if (cur.id === "s-verifica" && (prev.id === "s-nuovo" || prev.id === "s-dispositivo") && stato.it &&
        stato.it.risposte.every(function (r) { return !r.e; }) && stato.it.stato !== "chiuso") {
      var vuoto = stato.it.id;
      stato.visita.interventi = stato.visita.interventi.filter(function (x) { return x.id !== vuoto; });
      scrivi(CHIAVI.visita, stato.visita);
      modificato = false;
    }
    if (modificato) {
      if (cur.snap) { stato.visita = JSON.parse(cur.snap); scrivi(CHIAVI.visita, stato.visita); }
      else if (!cur.snap && stato.visita && !prev.snap) { stato.visita = null; togli(CHIAVI.visita); }
    }
    // firme disegnate e non confermate: si cancellano
    if (cur.id === "s-documento") { stato.docAperto = null; }
    ripristinaContesto(prev.ctx);
    tornando = true;
    try { prev.fn.apply(null, prev.args); } finally { tornando = false; salvaNoteDocumentoSospeso = false; }
    // i dati della schermata precedente restano quelli di quando ci si era entrati
    pila[pila.length - 1].snap = stato.visita ? JSON.stringify(stato.visita) : null;
    aggiornaIndietro();
  }
  var salvaNoteDocumentoSospeso = false;
  preparaHome = traccia("s-home", preparaHome);
  disegnaVisita = traccia("s-visita", disegnaVisita);
  apriSezione = traccia("s-sezione", apriSezione);
  preparaNuovo = traccia("s-nuovo", preparaNuovo);
  mostraVoce = traccia("s-verifica", mostraVoce);
  apriNC = traccia("s-nc", apriNC);
  mostraDocumento = traccia("s-documento", mostraDocumento);
  apriDispositivo = traccia("s-dispositivo", apriDispositivo);
  apriModifica = traccia("s-modifica", apriModifica);
  apriImpostazioni = traccia("s-impostazioni", apriImpostazioni);
  el("btn-indietro-glob").addEventListener("click", indietroSenzaSalvare);

  // ---------- avvio ----------
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }
  var nome = leggi(CHIAVI.tecnico, "");
  if (!nome) { mostra("s-registrazione"); return; }
  registraTecnico(nome);
  stato.visita = leggi(CHIAVI.visita, null);
  if (stato.visita && Array.isArray(stato.visita.interventi)) disegnaVisita();
  else { stato.visita = null; preparaHome(); }
  svuotaCoda();
  Promise.all([scaricaClienti().catch(function () {}), scaricaPiani().catch(function () {})]).then(function () {
    if (!el("s-home").classList.contains("nascosto") && !el("campo-cliente").value) preparaHome();
    else if (!el("s-visita").classList.contains("nascosto")) disegnaVisita();
  });
})();
