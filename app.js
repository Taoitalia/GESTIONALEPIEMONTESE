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
    coda: "ai.coda", visita: "ai.visita", ultimaLista: "ai.ultimaLista"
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
  var SCHERMATE = ["s-registrazione", "s-home", "s-visita", "s-nuovo", "s-verifica", "s-nc", "s-documento", "s-impostazioni"];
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
    svuotaCoda();
    preparaHome();
  }

  // ---------- nuovo intervento ----------
  function preparaNuovo() {
    var tipo = el("campo-tipo");
    tipo.innerHTML = "";
    tipo.appendChild(new Option("— scegli la check list —", ""));
    LISTE.forEach(function (l) { tipo.appendChild(new Option(l.nome, l.id)); });
    tipo.value = leggi(CHIAVI.ultimaLista, "") || "";
    el("campo-identificativo").value = "";
    el("nuovo-sotto").textContent = stato.visita.cliente + (stato.visita.ubicazione ? " — " + stato.visita.ubicazione : "");
    aggiornaAiutoTipo();
    mostra("s-nuovo");
  }
  function stessoTipo(id) {
    return stato.visita.interventi.filter(function (it) { return it.listaId === id; });
  }
  function aggiornaAiutoTipo() {
    var l = trovaLista(el("campo-tipo").value);
    el("aiuto-tipo").textContent = l ? l.voci.length + " voci · modulo " + l.modulo + " · versione " + l.versione +
      (l.norma ? " · rif. norm. " + l.norma : "") : "";
    var gia = l ? stessoTipo(l.id).length : 0;
    el("ident-facolt").textContent = gia ? "(obbligatorio)" : "(facoltativo)";
    el("aiuto-ident").textContent = gia
      ? "In questa visita c'è già " + (gia === 1 ? "un intervento" : gia + " interventi") + " di questo tipo: indica quale impianto stai controllando."
      : "Serve a distinguere più interventi dello stesso tipo.";
  }
  function iniziaIntervento() {
    var l = trovaLista(el("campo-tipo").value);
    if (!l) { alert("Scegli la check list da compilare."); return; }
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
    scrivi(CHIAVI.ultimaLista, l.id);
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
    if (!stato.it || stato.it.stato === "chiuso") return;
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
      it.visita_al_pdf = { cliente: stato.visita.cliente, ubicazione: stato.visita.ubicazione, altri: stato.visita.altri, tecnico: stato.visita.tecnico };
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
        pdf_nome: PdfChecklist.nomeFile(datiPdf()), pdf: b64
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
    scaricaClienti().then(function () {
      if (!el("s-home").classList.contains("nascosto") && !el("campo-cliente").value) preparaHome();
    }).catch(function () {});
  });
  el("campo-nome").addEventListener("keydown", function (ev) { if (ev.key === "Enter") el("btn-registra").click(); });
  el("campo-cliente").addEventListener("change", aggiornaCampoCliente);
  el("btn-apri-visita").addEventListener("click", apriVisita);
  el("btn-nuovo-intervento").addEventListener("click", preparaNuovo);
  el("btn-chiudi-visita").addEventListener("click", chiudiVisita);
  el("btn-modifica-visita").addEventListener("click", function () { preparaHome(true); });
  el("campo-tipo").addEventListener("change", aggiornaAiutoTipo);
  el("btn-inizia").addEventListener("click", iniziaIntervento);
  el("btn-annulla-nuovo").addEventListener("click", disegnaVisita);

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
  el("btn-alla-visita").addEventListener("click", function () { salvaVisita(); disegnaVisita(); });
  el("btn-elimina-intervento").addEventListener("click", function () {
    if (!stato.it || stato.it.stato === "chiuso") return;
    if (!confirm("Eliminare questo intervento? Le voci compilate andranno perse.")) return;
    var id = stato.it.id;
    stato.visita.interventi = stato.visita.interventi.filter(function (x) { return x.id !== id; });
    salvaVisita(); disegnaVisita();
  });
  el("btn-conferma-nc").addEventListener("click", confermaNC);
  el("btn-annulla-nc").addEventListener("click", mostraVoce);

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
  el("btn-doc-visita").addEventListener("click", function () { salvaNoteDocumento(); disegnaVisita(); });

  el("btn-impostazioni").addEventListener("click", apriImpostazioni);
  el("btn-chiudi-impostazioni").addEventListener("click", chiudiImpostazioni);
  el("btn-salva-nome").addEventListener("click", function () {
    if (registraTecnico(el("campo-nome-mod").value)) { alert("Nominativo aggiornato."); chiudiImpostazioni(); }
  });
  el("btn-aggiorna").addEventListener("click", function () {
    scaricaClienti()
      .then(function () { alert("Elenco clienti aggiornato."); chiudiImpostazioni(); })
      .catch(function () { alert("Non riesco a collegarmi all'ufficio. Controlla la linea e riprova."); });
  });
  el("btn-invia-coda").addEventListener("click", function () {
    if (!coda().length) { alert("Nessun documento in attesa."); return; }
    svuotaCoda().then(function (n) {
      alert(n ? "Documenti inviati: " + n + "." : "Invio non riuscito: nessun collegamento.");
      apriImpostazioni();
    });
  });
  window.addEventListener("online", function () { svuotaCoda(); });
  window.addEventListener("pagehide", function () { salvaNoteDocumento(); salvaVisita(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) { salvaNoteDocumento(); salvaVisita(); } });
  window.addEventListener("resize", function () {
    if (!el("s-documento").classList.contains("nascosto")) { FIRME.tecnico.prepara(); FIRME.cliente.prepara(); }
  });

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
  scaricaClienti().then(function () {
    if (!el("s-home").classList.contains("nascosto") && !el("campo-cliente").value) preparaHome();
  }).catch(function () {});
})();
