// SEI EXTRACTOR & PRE-CONFORMIDADE v5.2 - SEI-AC
// Cole o bloco inteiro no Console da pagina do processo SEI.
// Requer sessao autenticada no SEI. Nao envia dados a servidor externo.
// Bibliotecas publicas: PDF.js 3.11.174 e JSZip 3.10.1 (carregadas sob demanda).

(async () => {
  "use strict";

  const VERSION = "5.2";
  const CFG = {
    timeoutDocumento: 6500,
    intervaloLeitura: 250,
    estabilidade: 2,
    modoDownloadBinarios: "somente_sem_texto",
    exportarTxt: true,
    exportarJson: true,
    exportarDashboardHtml: true,
    pdfjs: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    pdfWorker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
    jszip: "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"
  };

  const log = (...x) => console.log(`[SEI Extractor v${VERSION}]`, ...x);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clean = s => (s || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();
  const safeName = s => (s || "documento").replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, "_").slice(0, 100);
  const escHtml = s => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const loadScript = (src, test) => new Promise((resolve, reject) => {
    if (test()) return resolve();

    const old = [...document.scripts].find(x => x.src === src);
    if (old) {
      old.addEventListener("load", resolve, { once: true });
      old.addEventListener("error", () => reject(new Error("Falha ao carregar " + src)), { once: true });
      return;
    }

    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Falha ao carregar " + src));
    document.head.appendChild(s);
  });

  const rootTree = document.querySelector("#ifrArvore");
  const outer = document.querySelector("#ifrConteudoVisualizacao");
  const treeDoc = rootTree?.contentDocument;

  if (!treeDoc || !outer) {
    console.error("Nao encontrei #ifrArvore ou #ifrConteudoVisualizacao. Abra a tela do processo e execute novamente.");
    return;
  }

  const processoNumero = (() => {
    const el = treeDoc.querySelector('a[href*="procedimento_trabalhar"], .infraArvoreNoSelecionado, span[id^="span"]');
    const txt = clean(treeDoc.body?.innerText || "");
    const m = txt.match(/\b\d{4}\.\d{6}\.\d{5}\/\d{4}-\d{2}\b/);
    return m ? m[0] : (clean(el?.textContent || "").match(/\d[\d./-]+/)?.[0] || "Processo SEI");
  })();

  const getLinks = () => {
    const vistos = new Set();
    return [...treeDoc.querySelectorAll("a")].filter(a => {
      const href = a.getAttribute("href") || "";
      const title = clean(a.innerText || a.textContent || a.getAttribute("title") || "");
      if (!title || !href.includes("arvore_visualizar") || !/id_documento=/.test(href)) {
        return false;
      }
      const { idDocumento, idAnexo } = parseIds(href);
      const chave = `${idDocumento}__${idAnexo}`;
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });
  };

  const parseIds = href => {
    const u = new URL(href, location.href);
    return {
      idDocumento: u.searchParams.get("id_documento") || "",
      idAnexo: u.searchParams.get("id_anexo") || ""
    };
  };

  const extrairCodigoSeiTitulo = titulo => {
    const m = (titulo || "").match(/\((\d{7,10})\)/);
    return m ? m[1] : "";
  };

  const readFrame = () => {
    try {
      const od = outer.contentDocument || outer.contentWindow?.document;
      const frame = od?.querySelector("#ifrVisualizacao, iframe");
      const src = frame?.src || frame?.getAttribute("src") || "";

      let doc = null;
      try {
        doc = frame?.contentDocument || frame?.contentWindow?.document;
      } catch (_) {}

      const txt = clean(doc?.body?.innerText || doc?.body?.textContent || "");
      const links = doc ? [...doc.querySelectorAll("a")].map(a => ({
        text: clean(a.innerText || a.textContent),
        href: a.href || a.getAttribute("href") || ""
      })) : [];

      return { src, txt, links, blocked: false };
    } catch (e) {
      return { src: "", txt: "", links: [], blocked: true };
    }
  };

  const waitChange = async before => {
    const start = Date.now();
    let last = null;
    let stable = 0;
    let latest = readFrame();

    while (Date.now() - start < CFG.timeoutDocumento) {
      await sleep(CFG.intervaloLeitura);
      latest = readFrame();

      const changed = (latest.src && latest.src !== before.src) ||
        (latest.txt.length > 20 && latest.txt !== before.txt);

      if (changed) {
        if (last && latest.src === last.src && latest.txt === last.txt) {
          stable++;
        } else {
          stable = 0;
        }
        last = { src: latest.src, txt: latest.txt };
        if (stable >= CFG.estabilidade) return latest;
      }
    }

    return latest;
  };

  const getAttachmentUrl = (clickedAnchor, href, links) => {
    const all = [href, ...links.map(x => x.href)];
    let node = clickedAnchor;

    for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
      if (node.querySelectorAll) {
        for (const el of node.querySelectorAll(
          'a.ancoraVisualizacaoArvore, a[href*="documento_download_anexo"]'
        )) {
          all.push(el.href || el.getAttribute("href") || "");
        }
      }
    }

    for (const raw of all) {
      if (!raw) continue;
      try {
        const u = new URL(raw, location.href);
        if (/documento_download_anexo/i.test(u.href) && u.searchParams.get("id_anexo")) {
          return u.href;
        }
        if (u.searchParams.get("id_anexo") && /download|anexo/i.test(u.href)) {
          return u.href;
        }
      } catch (_) {}
    }

    return "";
  };

  const getMime = (buf, header) => {
    const b = new Uint8Array(buf);
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
    if (b[0] === 0x50 && b[1] === 0x4b) return "application/zip";
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return "image/webp";
    return (header || "").split(";")[0].trim().toLowerCase() || "application/octet-stream";
  };

  const extFor = mime => ({
    "application/pdf": "pdf",
    "application/zip": "zip",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp"
  }[mime] || "bin");

  const downloadBlob = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const deveBaixarBinario = ({ precisaLerAnexo, semTextoExtraido, erro }) => {
    if (CFG.modoDownloadBinarios === "nenhum") return false;
    if (CFG.modoDownloadBinarios === "tudo") return true;
    return Boolean(precisaLerAnexo || semTextoExtraido || erro);
  };

  const getZip = async () => {
    await loadScript(CFG.jszip, () => !!window.JSZip);
    return window.JSZip;
  };

  const getPdf = async () => {
    await loadScript(CFG.pdfjs, () => !!window.pdfjsLib);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = CFG.pdfWorker;
    return window.pdfjsLib;
  };

  const extractDocx = async buf => {
    const JSZip = await getZip();
    const zip = await JSZip.loadAsync(buf);
    const xmlFile = zip.file("word/document.xml");
    if (!xmlFile) throw new Error("DOCX sem word/document.xml");

    const xml = await xmlFile.async("text");
    const xmlDoc = new DOMParser().parseFromString(xml, "application/xml");
    if (xmlDoc.querySelector("parsererror")) throw new Error("XML DOCX invalido");

    const paragraphs = [...xmlDoc.getElementsByTagName("w:p")].map(p =>
      [...p.getElementsByTagName("w:t")].map(t => t.textContent || "").join("")
    ).filter(Boolean);

    const tables = [...xmlDoc.getElementsByTagName("w:tbl")].map(tbl =>
      [...tbl.getElementsByTagName("w:tr")].map(tr =>
        [...tr.getElementsByTagName("w:tc")].map(tc =>
          [...tc.getElementsByTagName("w:p")].map(p =>
            [...p.getElementsByTagName("w:t")].map(t => t.textContent || "").join("")
          ).join(" ")
        ).join(" | ")
      ).join("\n")
    );

    const extra = [];
    for (const path of [
      "word/header1.xml", "word/header2.xml", "word/footer1.xml",
      "word/footer2.xml", "word/footnotes.xml", "word/endnotes.xml"
    ]) {
      const f = zip.file(path);
      if (f) {
        const d = new DOMParser().parseFromString(await f.async("text"), "application/xml");
        const t = [...d.getElementsByTagName("w:t")].map(x => x.textContent || "").join(" ");
        if (clean(t)) extra.push(`[${path}]\n${clean(t)}`);
      }
    }

    return clean([...paragraphs, ...tables, ...extra].join("\n"));
  };

  const extractPdf = async buf => {
    const pdfjs = await getPdf();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
    const pages = [];
    const empty = [];

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const text = clean(content.items.map(i => i.str || "").join(" "));
      if (text) {
        pages.push(`--- Pagina ${p} ---\n${text}`);
      } else {
        empty.push(p);
        pages.push(`--- Pagina ${p} ---\n[Sem texto extraivel; possivel pagina digitalizada/imagem]`);
      }
    }

    return { text: pages.join("\n\n"), pages: pdf.numPages, emptyPages: empty };
  };

  const extrairObjetoResumo = (docs, fullCorpus) => {
    const mMat = fullCorpus.match(/\b(HD\s+Externo\s*\d*\s*(?:TB|GB)?|\u00e1gua\s+mineral[^\n|]{0,35}|agua\s+mineral[^\n|]{0,35}|Ve\u00edcul[^\n|]{0,30}|Veicul[^\n|]{0,30}|Caminh\u00e3[^\n|]{0,30}|Caminha[^\n|]{0,30})/i);
    if (mMat) return clean(mMat[1]).slice(0, 45);

    const mObj = fullCorpus.match(/(?:Objeto|Descri\u00e7\u00e3o\s+do\s+Material|Descricao\s+do\s+Material)[:\s-]+([^\n\r]{5,90})/i);
    if (mObj) {
      const limpo = clean(mObj[1]).replace(/\s*(?:Prazo|Valor|Vig\u00eancia|Vigencia|Quant\.?|da\s+Ordem|vinculada).*$/i, "").trim();
      if (limpo.length >= 4 && !/^(?:da\s+Ordem|de\s+Entrega|vinculada)/i.test(limpo)) {
        return limpo.slice(0, 45);
      }
    }
    return "Objeto_SEI";
  };

  const buildPrefixoPastaVirtual = (contrato, objeto) => {
    const cParte = contrato && contrato !== "N\u00e3o identificado" && contrato !== "Nao identificado"
      ? `Contrato_${safeName(contrato)}`
      : "Sem_Contrato";
    const oParte = objeto ? safeName(objeto) : "Objeto_SEI";
    return `${cParte}__${oParte}`;
  };

  const downloadName = (doc, ext, prefixo = "") => {
    const base = `${String(doc.n).padStart(3, "0")}_${safeName(doc.idDocumento || doc.idAnexo || "sem_id")}_${safeName(doc.titulo)}.${ext}`;
    return prefixo ? `${prefixo}___${base}` : base;
  };

  const extrairContratada = (docs, fullCorpus) => {
    for (const d of docs) {
      const mEmp = (d.titulo || "").match(/Empenho\s+([A-Z0-9 .,&-]{4,55}?)\s*\(R\$/i);
      if (mEmp) return clean(mEmp[1]);
    }

    const candidatos = [...fullCorpus.matchAll(/(?:Contratada|Fornecedor|Favorecido|Raz[a\u00e3]o\s+Social)[:\s-]+([^\n\r]{4,75})/gi)];
    for (const m of candidatos) {
      const cand = clean(m[1]).replace(/\s*(?:CNPJ|CPF|Insc\.?|End\.?|Telefone).*$/i, "").trim();
      if (!cand) continue;
      if (/^(?:deve|devem|emitir|apresentar|encaminhar|manter|comprovar|o\s+documento|a\s+nota|que\s+o)\b/i.test(cand)) continue;
      if (/\b(?:Ltda\.?|S\.?A\.?|ME|EPP|EIRELI)\b/i.test(cand) || (cand.length >= 6 && /^[A-Z0-9]/.test(cand))) {
        return cand.slice(0, 65);
      }
    }

    const cnpjMatch = fullCorpus.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/);
    return cnpjMatch ? `CNPJ ${cnpjMatch[0]}` : "N\u00e3o identificada";
  };

  const extrairCnpj = fullCorpus => {
    const cnpjs = [...fullCorpus.matchAll(/\b(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\b/g)].map(m => m[1]);
    const cnpjPmac = "04.034.484/0001-40";
    const filtrados = cnpjs.filter(c => c !== cnpjPmac);
    return filtrados[0] || cnpjs[0] || "[INFORMAR CNPJ]";
  };

  const analisarPreConformidade = (docs, procNum) => {
    const findings = [];
    const okItems = [];
    let seq = 1;
    const nextId = () => `F-${String(seq++).padStart(2, "0")}`;

    const fullCorpus = docs.map(d => `[DOC ${d.n} | ${d.titulo} | ID ${d.idDocumento}]\n${d.texto}`).join("\n\n");

    const contratoMatch = fullCorpus.match(/Contrato(?:\s+Administrativo)?\s*n[o\u00ba\u00b0.]*\s*([\d./-]+)/i);
    const contrato = contratoMatch ? contratoMatch[1] : "N\u00e3o identificado";
    const contratada = extrairContratada(docs, fullCorpus);
    const cnpjContratada = extrairCnpj(fullCorpus);
    const objetoResumo = extrairObjetoResumo(docs, fullCorpus);
    const prefixoArquivos = buildPrefixoPastaVirtual(contrato, objetoResumo);

    const parseMoeda = s => parseFloat(String(s || "").replace(/\./g, "").replace(",", "."));

    const extrairValoresPorContexto = (padraoContexto, janela = 90) => {
      const rxCtx = new RegExp(padraoContexto, "gi");
      const achados = [];
      let m;
      while ((m = rxCtx.exec(fullCorpus)) !== null) {
        const inicio = Math.max(0, m.index - janela);
        const fim = Math.min(fullCorpus.length, m.index + m[0].length + janela);
        const trecho = fullCorpus.slice(inicio, fim);
        for (const vm of trecho.matchAll(/R\$\s*([\d.]+,\d{2})/g)) {
          const val = parseMoeda(vm[1]);
          if (!isNaN(val) && val > 0 && val < 50000000) {
            achados.push({ raw: `R$ ${vm[1]}`, val });
          }
        }
      }
      return achados;
    };

    const matchDoc = (d, rxTitulo, rxCabecalho) => {
      const cab = (d.texto || "").slice(0, 450);
      return rxTitulo.test(d.titulo || "") || (rxCabecalho ? rxCabecalho.test(cab) : false);
    };

    const docsContrato = docs.filter(d => matchDoc(d, /\bcontrato\b|extrato de contrato|ades[a\u00e3]o/i, /^contrato\s+n[o\u00ba\u00b0.]/im));
    const docsPubExtrato = docs.filter(d => matchDoc(d, /publica[c\u00e7][a\u00e3]o|extrato|di[a\u00e1]rio oficial|\bdoe\b/i, /di[a\u00e1]rio\s+oficial\s+do\s+estado/i));
    const docsPortaria = docs.filter(d => matchDoc(d, /portaria|designa[c\u00e7][a\u00e3]o/i, /portaria\s+n[o\u00ba\u00b0.]/i));
    const docsEmpenho = docs.filter(d => matchDoc(d, /nota de empenho|\bempenho\b/i, /nota\s+de\s+empenho/i));
    const docsOrdem = docs.filter(d => matchDoc(d, /ordem de fornecimento|ordem de servi[c\u00e7]o|ordem de entrega/i, /ordem\s+de\s+(?:fornecimento|servi[c\u00e7]o|entrega)/i));
    const docsNfe = docs.filter(d => matchDoc(d, /nota fiscal|\bnf-?e\b|\bdanfe\b|carta de corre[c\u00e7][a\u00e3]o/i, /danfe|documento\s+auxiliar\s+da\s+nota\s+fiscal|carta\s+de\s+corre[c\u00e7][a\u00e3]o/i));
    const docsAtesto = docs.filter(d => matchDoc(d, /atesto/i, /atesto\s+(?:de\s+)?nota\s+fiscal/i));
    const docsTrp = docs.filter(d => matchDoc(d, /recebimento provis[o\u00f3]rio|\btrp\b/i, /termo\s+de\s+recebimento\s+provis[o\u00f3]rio/i));
    const docsTrd = docs.filter(d => matchDoc(d, /recebimento definitivo|\btrd\b/i, /termo\s+de\s+recebimento\s+definitivo/i));
    const docsFisc = docs.filter(d => matchDoc(d, /relat[o\u00f3]rio de fiscaliza[c\u00e7][a\u00e3]o|fiscaliza[c\u00e7][a\u00e3]o|parecer/i, /relat[o\u00f3]rio\s+de\s+fiscaliza[c\u00e7][a\u00e3]o/i));
    const docsCert = docs.filter(d => matchDoc(d, /certid[a\u00e3]o|fgts|trabalhista|fazenda|regularidade/i, /certid[a\u00e3]o\s+(negativa|positiva)/i));

    const valoresEmpenhoNf = [
      ...extrairValoresPorContexto("(?:nota\\s+de\\s+empenho|\\bempenho\\b|nota\\s+fiscal|\\bnf-?e\\b|\\bdanfe\\b)", 100),
      ...docsEmpenho.flatMap(d => {
        const alvo = `${d.titulo || ""}\n${d.texto || ""}`;
        return [...alvo.matchAll(/R\$\s*([\d.]+,\d{2})/g)].map(m => ({
          raw: `R$ ${m[1]}`,
          val: parseMoeda(m[1])
        })).filter(x => !isNaN(x.val) && x.val > 0 && x.val < 50000000);
      }),
      ...docsNfe.flatMap(d => {
        const alvo = `${d.titulo || ""}\n${d.texto || ""}`;
        return [...alvo.matchAll(/(?:valor\s+total|total\s+da\s+nota|valor\s+l[i\u00ed]quido|R\$)\s*:?\s*R?\$\s*([\d.]+,\d{2})/gi)].map(m => ({
          raw: `R$ ${m[1]}`,
          val: parseMoeda(m[1])
        })).filter(x => !isNaN(x.val) && x.val > 0 && x.val < 50000000);
      })
    ];

    const valoresLiquidacaoExecucao = extrairValoresPorContexto(
      "(?:liquida[c\u00e7][a\u00e3]o|pagamento|ordem\\s+de\\s+(?:fornecimento|servi[c\u00e7]o|entrega)|recebimento)",
      80
    );

    const todosValores = [...fullCorpus.matchAll(/R\$\s*([\d.]+,\d{2})/g)]
      .map(m => ({ raw: m[0], val: parseMoeda(m[1]) }))
      .filter(x => !isNaN(x.val) && x.val > 0 && x.val < 50000000);

    const escolherMaisFrequenteOuMaior = lista => {
      if (!lista.length) return "";
      const freq = new Map();
      for (const item of lista) {
        freq.set(item.raw, (freq.get(item.raw) || 0) + 1);
      }
      return [...lista].sort((a, b) => {
        const df = (freq.get(b.raw) || 0) - (freq.get(a.raw) || 0);
        if (df !== 0) return df;
        return b.val - a.val;
      })[0]?.raw || "";
    };

    const valorRef =
      escolherMaisFrequenteOuMaior(valoresEmpenhoNf) ||
      escolherMaisFrequenteOuMaior(valoresLiquidacaoExecucao) ||
      todosValores.sort((a, b) => b.val - a.val)[0]?.raw ||
      "N\u00e3o identificado";

    const docsSemLeitura = docs.filter(d =>
      !d.texto ||
      d.texto.trim().length < 250 ||
      d.status === "ERRO" ||
      d.status === "Somente imagem (sem OCR)" ||
      d.status === "PDF sem texto (imagem/escaneado)"
    );

    const docsPaginasParciais = docs.filter(d =>
      !docsSemLeitura.includes(d) && (d.paginasSemTexto?.length > 0)
    );

    if (docsSemLeitura.length) {
      findings.push({
        id: nextId(),
        sev: "CRIT",
        origem: "SCRIPT",
        label: "Cr\u00edtico / Integridade da Leitura",
        titulo: `${docsSemLeitura.length} documento(s) sem texto extra\u00edvel, com imagem/OCR pendente ou falha`,
        desc: "Estes documentos n\u00e3o tiveram texto extra\u00eddo pelo leitor autom\u00e1tico e exigem confer\u00eancia visual direta no SEI.",
        docs: "Conferir no SEI os documentos listados abaixo:",
        docsLista: docsSemLeitura.map(d =>
          `Doc. ${d.n} - ${d.titulo} | ID SEI: ${d.idDocumento || "sem ID"} | Status: ${d.status}`
        ),
        diligencia: `Realizar confer\u00eancia visual direta nos autos dos documentos sem texto extra\u00eddo/OCR (${docsSemLeitura.map(d => `${d.titulo} - ID ${d.idDocumento}`).join(", ")}).`
      });
    } else {
      okItems.push({
        titulo: "100% dos documentos com texto extra\u00eddo",
        detalhe: `Todos os ${docs.length} documentos da \u00e1rvore tiveram texto extra\u00eddo sem arquivos sem OCR ou falhas.`
      });
    }

    if (docsPaginasParciais.length) {
      okItems.push({
        titulo: "PDFs com texto extra\u00eddo e p\u00e1ginas pontuais sem camada de texto",
        detalhe: docsPaginasParciais.map(d =>
          `Doc. ${d.n} (${d.titulo} - ID ${d.idDocumento}): ${d.chars.toLocaleString("pt-BR")} chars extra\u00eddos; p\u00e1g. sem texto: ${d.paginasSemTexto.join(", ")}`
        ).join(" ; ")
      });
    }

    const pecasEssenciais = [
      { nome: "Contrato / Extrato / Ades\u00e3o", lista: docsContrato, critico: true },
      { nome: "Nota de Empenho", lista: docsEmpenho, critico: true },
      { nome: "Nota Fiscal / DANFE", lista: docsNfe, critico: true },
      { nome: "Termo de Recebimento Provis\u00f3rio (TRP)", lista: docsTrp, critico: false },
      { nome: "Termo de Recebimento Definitivo (TRD)", lista: docsTrd, critico: true },
      { nome: "Relat\u00f3rio / Portaria de Fiscaliza\u00e7\u00e3o", lista: [...docsFisc, ...docsPortaria], critico: false },
      { nome: "Certid\u00f5es de Regularidade", lista: docsCert, critico: false }
    ];

    const faltantes = pecasEssenciais.filter(p => p.lista.length === 0);
    const presentes = pecasEssenciais.filter(p => p.lista.length > 0);

    if (presentes.length) {
      okItems.push({
        titulo: `Pe\u00e7as-chave identificadas (${presentes.length}/${pecasEssenciais.length})`,
        detalhe: presentes.map(p => `${p.nome}: ${p.lista.map(d => `Doc. ${d.n}`).join(", ")}`).join(" ; ")
      });
    }

    if (faltantes.length) {
      findings.push({
        id: nextId(),
        sev: faltantes.some(f => f.critico) ? "CRIT" : "WARN",
        origem: "SCRIPT",
        label: "Instru\u00e7\u00e3o / Pe\u00e7as Faltantes",
        titulo: `Pe\u00e7a(s) n\u00e3o localizada(s) por t\u00edtulo/cabe\u00e7alho: ${faltantes.map(f => f.nome).join(", ")}`,
        desc: "Verifique se esses documentos constam dentro de anexos PDF sem OCR, com nomenclatura diferente ou em processo vinculado.",
        docs: "Conferir na \u00e1rvore do processo SEI e nos documentos sem texto/OCR.",
        docsLista: [],
        diligencia: `Verificar a juntada ou vincula\u00e7\u00e3o aos autos de: ${faltantes.map(f => f.nome).join("; ")}.`
      });
    }

    const rxRessalva = /(sem funcionamento|defeito|avaria|inoperante|pendente de reparo|pend[e\u00ea]ncia|ressalva|diverg[e\u00ea]ncia|n[a\u00e3]o funciona)/i;
    const trpComRessalva = docsTrp.filter(d => rxRessalva.test(d.texto));
    const trdSemRessalva = docsTrd.filter(d => /sem ocorr[e\u00ea]ncias|satisfat[o\u00f3]ri|sem ressalva|recebimento definitivo/i.test(d.texto) && !rxRessalva.test(d.texto));

    if (trpComRessalva.length && trdSemRessalva.length) {
      const trechos = trpComRessalva.map(d => {
        const m = d.texto.match(new RegExp(`.{0,80}${rxRessalva.source}.{0,100}`, "i"));
        return `Doc. ${d.n} (${d.idDocumento}): "${clean(m?.[0] || "")}"`;
      }).join(" | ");

      findings.push({
        id: nextId(),
        sev: "CRIT",
        origem: "SCRIPT",
        label: "Cr\u00edtico / Recebimento",
        titulo: "Ocorr\u00eancia/ressalva no Recebimento Provis\u00f3rio sem comprova\u00e7\u00e3o de reparo no Definitivo",
        desc: `O TRP registrou ressalva (${trechos}), enquanto o TRD/Fiscaliza\u00e7\u00e3o atestou recebimento definitivo sem juntar comprova\u00e7\u00e3o do saneamento.`,
        docs: "Abrir no SEI:",
        docsLista: [...trpComRessalva, ...trdSemRessalva].map(d =>
          `Doc. ${d.n} - ${d.titulo} | ID SEI: ${d.idDocumento || "sem ID"}`
        ),
        diligencia: "Comprovar documentalmente o reparo/saneamento das ocorr\u00eancias apontadas no Recebimento Provis\u00f3rio antes do atesto definitivo e pagamento."
      });
    }

    const placasSet = new Set([...fullCorpus.matchAll(/\b([A-Z]{3}-?\d[A-Z0-9]\d{2})\b/g)].map(m => m[1].replace("-", "")));
    const chassisAll = [...fullCorpus.matchAll(/\b(9[A-Z0-9]{15,17})\b/g)].map(m => m[1]);
    const chassisInvalidos = [...new Set(chassisAll.filter(c => c.length !== 17))];

    if (chassisInvalidos.length) {
      const docsChassi = docs.filter(d => chassisInvalidos.some(c => d.texto.includes(c)));
      findings.push({
        id: nextId(),
        sev: "WARN",
        origem: "SCRIPT",
        label: "Diverg\u00eancia / Chassi",
        titulo: `Chassi(s) fora do padr\u00e3o de 17 caracteres (${chassisInvalidos.map(c => `${c} [${c.length}c]`).join(", ")})`,
        desc: "Foram detectados c\u00f3digos de chassi com quantidade de caracteres diferente de 17 no texto extra\u00eddo.",
        docs: "Abrir no SEI:",
        docsLista: docsChassi.length
          ? docsChassi.map(d => `Doc. ${d.n} - ${d.titulo} | ID SEI: ${d.idDocumento || "sem ID"}`)
          : ["TRD, NF-e e CRLVs"],
        diligencia: `Conferir e retificar as numera\u00e7\u00f5es de chassi com tamanho irregular (${chassisInvalidos.map(c => `${c} [${c.length} caracteres]`).join(", ")}) frente \u00e0s NF-e e CRLVs.`
      });
    }

    const anosEncontrados = [...new Set([...fullCorpus.matchAll(/\b(20\d{2}\s*\/\s*20\d{2})\b/g)].map(m => m[1].replace(/\s+/g, "")))];
    if (anosEncontrados.length > 1) {
      const docsAnos = docs.filter(d => anosEncontrados.some(a => d.texto.includes(a)));
      findings.push({
        id: nextId(),
        sev: "WARN",
        origem: "SCRIPT",
        label: "Diverg\u00eancia / Ano-Modelo",
        titulo: `Combina\u00e7\u00f5es distintas de Ano Fab/Mod nos autos: ${anosEncontrados.join(" vs. ")}`,
        desc: "H\u00e1 diverg\u00eancia de ano de fabrica\u00e7\u00e3o/modelo entre os documentos extra\u00eddos.",
        docs: "Abrir no SEI:",
        docsLista: docsAnos.map(d => `Doc. ${d.n} - ${d.titulo} | ID SEI: ${d.idDocumento || "sem ID"}`),
        diligencia: `Esclarecer e uniformizar o ano de fabrica\u00e7\u00e3o/modelo (${anosEncontrados.join(" vs. ")}) entre os documentos do processo.`
      });
    }

    const datasAnomalas = [...new Set([...fullCorpus.matchAll(/\b\d{2}\/\d{2}\/(?:20\d|\d{3})\b/g)].map(m => m[0]))];
    if (datasAnomalas.length) {
      const docsData = docs.filter(d => datasAnomalas.some(dt => d.texto.includes(dt)));
      findings.push({
        id: nextId(),
        sev: "WARN",
        origem: "SCRIPT",
        label: "Erro Material / Datas",
        titulo: `Data(s) com ano truncado/an\u00f4malo: ${datasAnomalas.join(", ")}`,
        desc: "Foi encontrada data com ano incompleto no texto extra\u00eddo.",
        docs: "Abrir no SEI:",
        docsLista: docsData.map(d => `Doc. ${d.n} - ${d.titulo} | ID SEI: ${d.idDocumento || "sem ID"}`),
        diligencia: `Saneamento de erro material na grafia de data(s) (${datasAnomalas.join(", ")}) nos documentos indicados.`
      });
    }

    const retencoes = [...fullCorpus.matchAll(/(?:IRPJ|IRRF|INSS|ISS|Reten[c\u00e7][a\u00e3]o|Desconto)[^\n]{0,60}R\$\s*([\d.]+,\d{2})/gi)];
    if (retencoes.length && docsNfe.length) {
      okItems.push({
        titulo: "Reten\u00e7\u00e3o tribut\u00e1ria identificada nas NF-e / documentos",
        detalhe: `${retencoes.length} refer\u00eancia(s) de reten\u00e7\u00e3o/desconto localizada(s); conferir reten\u00e7\u00f5es na liquida\u00e7\u00e3o.`
      });
    }

    const items = [...placasSet].sort().map((placa, idx) => {
      const docsPlaca = docs.filter(d => new RegExp(placa.slice(0, 3) + "-?" + placa.slice(3), "i").test(d.texto));
      const contextoPlaca = docsPlaca.map(d => {
        const i = d.texto.search(new RegExp(placa.slice(0, 3) + "-?" + placa.slice(3), "i"));
        return i >= 0 ? d.texto.slice(Math.max(0, i - 180), i + 260) : "";
      }).join(" ");

      const chassisPlaca = [...new Set([...contextoPlaca.matchAll(/\b(9[A-Z0-9]{15,17})\b/g)].map(m => m[1]))];
      const anosPlaca = [...new Set([...contextoPlaca.matchAll(/\b(20\d{2}\s*\/\s*20\d{2})\b/g)].map(m => m[1].replace(/\s+/g, "")))];

      const chassisFormatados = chassisPlaca.length
        ? chassisPlaca.map(c => c.length === 17 ? `${c} (17c OK)` : `${c} (${c.length}c INV\u00c1LIDO)`).join(" | ")
        : "Conferir no SEI";

      const temChassiInvalido = chassisPlaca.some(c => c.length !== 17);
      const temMultiChassi = chassisPlaca.length > 1;
      const diffChassi = temChassiInvalido || temMultiChassi;
      const diffAno = anosPlaca.length > 1;
      const temRessalvaPlaca = rxRessalva.test(contextoPlaca);

      const motivos = [];
      if (temChassiInvalido) {
        const inv = chassisPlaca.filter(c => c.length !== 17).map(c => `${c} tem ${c.length} d\u00edgitos (esperado 17)`).join("; ");
        motivos.push(`Chassi inv\u00e1lido: ${inv}`);
      }
      if (temMultiChassi) {
        motivos.push("Mais de um chassi associado ao mesmo contexto");
      }
      if (diffAno) {
        motivos.push(`Ano-modelo divergente (${anosPlaca.join(" vs. ")})`);
      }
      if (temRessalvaPlaca) {
        motivos.push("Ressalva/ocorr\u00eancia textual pr\u00f3xima \u00e0 placa");
      }

      return {
        item: String(idx + 1).padStart(2, "0"),
        placa,
        chassis: chassisFormatados,
        diffChassi,
        anos: anosPlaca.join(" vs. ") || "Conferir",
        diffAno,
        docsRef: docsPlaca.map(d => `Doc.${d.n}`).join(", ") || "-",
        obs: motivos.length ? motivos.join(" ; ") : "OK na extra\u00e7\u00e3o textual"
      };
    });

    const mapChecklist = lista => lista.map(d => {
      const cod = extrairCodigoSeiTitulo(d.titulo);
      return cod ? `${d.titulo} (${cod})` : `${d.titulo} (ID ${d.idDocumento})`;
    }).join("; ");

    const checklistCge = {
      contrato: mapChecklist(docsContrato),
      publicacao: mapChecklist(docsPubExtrato),
      portaria: mapChecklist(docsPortaria),
      empenho: mapChecklist(docsEmpenho),
      ordem: mapChecklist(docsOrdem),
      notaFiscal: mapChecklist(docsNfe),
      atesto: mapChecklist(docsAtesto),
      trp: mapChecklist(docsTrp),
      trd: mapChecklist(docsTrd),
      fiscalizacao: mapChecklist(docsFisc),
      certidoes: mapChecklist(docsCert)
    };

    return {
      processo: procNum,
      contrato,
      contratada,
      cnpjContratada,
      objetoResumo,
      prefixoArquivos,
      valorRef,
      docsTotal: docs.length,
      docsSemTexto: docsSemLeitura.length,
      checklistCge,
      okItems,
      findings,
      items,
      documentos: docs.map(d => ({
        n: d.n,
        titulo: d.titulo,
        idDocumento: d.idDocumento || "-",
        codigoSei: extrairCodigoSeiTitulo(d.titulo) || "-",
        tipo: d.tipo,
        status: d.status,
        chars: d.chars,
        baixado: d.arquivoBaixado ? d.nomeArquivo : "n\u00e3o",
        alerta: docsSemLeitura.includes(d)
      }))
    };
  };

  const buildDashboardHtml = auditData => `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pr\u00e9-Conformidade SEI - ${escHtml(auditData.processo)}</title>
  <style>
    :root {
      --bg: #0b0f17;
      --surface: #121826;
      --surface-2: #182032;
      --border: #263148;
      --text: #e6edf7;
      --muted: #93a4be;
      --accent: #38bdf8;
      --ai: #a78bfa;
      --ai-bg: rgba(167, 139, 250, 0.14);
      --ok: #22c55e;
      --ok-bg: rgba(34, 197, 94, 0.12);
      --warn: #f59e0b;
      --warn-bg: rgba(245, 158, 11, 0.14);
      --crit: #ef4444;
      --crit-bg: rgba(239, 68, 68, 0.16);
      --info-bg: rgba(56, 189, 248, 0.12);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 24px;
    }
    .container { max-width: 1380px; margin: 0 auto; }
    header {
      display: flex; flex-wrap: wrap; justify-content: space-between;
      align-items: flex-start; gap: 16px;
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 14px; padding: 20px 24px; margin-bottom: 20px;
    }
    .eyebrow {
      font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase;
      color: var(--accent); font-weight: 700; margin-bottom: 6px;
    }
    h1 { font-size: 20px; font-weight: 700; margin-bottom: 6px; }
    .meta { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; color: var(--muted); }
    .meta span strong { color: var(--text); font-weight: 600; }
    .header-actions { display: flex; flex-wrap: wrap; gap: 10px; }
    button {
      background: var(--surface-2); color: var(--text);
      border: 1px solid var(--border); border-radius: 8px;
      padding: 9px 14px; font-size: 13px; font-weight: 600;
      cursor: pointer; transition: 0.15s ease;
    }
    button:hover { border-color: var(--accent); background: #1e293b; }
    button.primary { background: var(--accent); color: #06101d; border-color: var(--accent); }
    button.ai-btn { background: var(--ai-bg); color: #ddd6fe; border-color: rgba(167, 139, 250, 0.45); }
    button.ai-btn:hover { background: rgba(167, 139, 250, 0.25); border-color: var(--ai); }
    button.ok-btn { background: var(--ok-bg); color: #bbf7d0; border-color: rgba(34, 197, 94, 0.45); }
    button.ok-btn:hover { background: rgba(34, 197, 94, 0.22); border-color: var(--ok); }
    .ai-summary-card {
      background: linear-gradient(135deg, rgba(167, 139, 250, 0.12), rgba(56, 189, 248, 0.08));
      border: 1px solid rgba(167, 139, 250, 0.4);
      border-radius: 14px; padding: 16px 20px; margin-bottom: 20px; display: none;
    }
    .ai-summary-head {
      display: flex; justify-content: space-between; align-items: center; gap: 10px;
      margin-bottom: 8px; font-size: 12px; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.06em; color: #ddd6fe;
    }
    .ai-summary-text { font-size: 13.5px; color: var(--text); }
    .kpis {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
      gap: 14px; margin-bottom: 20px;
    }
    .kpi {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 16px 18px;
    }
    .kpi-label { font-size: 12px; color: var(--muted); margin-bottom: 6px; }
    .kpi-val { font-size: 26px; font-weight: 800; }
    .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .c-ok { color: var(--ok); } .c-warn { color: var(--warn); } .c-crit { color: var(--crit); } .c-ai { color: var(--ai); }
    .toolbar {
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px;
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 14px 18px; margin-bottom: 20px;
    }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; }
    .chip {
      padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600;
      background: var(--surface-2); color: var(--muted); border: 1px solid var(--border);
    }
    .chip.active { background: var(--info-bg); color: var(--accent); border-color: var(--accent); }
    .search {
      min-width: 260px; background: var(--bg); color: var(--text);
      border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; font-size: 13px;
    }
    .grid-2 { display: grid; grid-template-columns: 1.35fr 0.95fr; gap: 20px; margin-bottom: 20px; }
    @media (max-width: 1050px) { .grid-2 { grid-template-columns: 1fr; } }
    .card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 14px; padding: 18px 20px; margin-bottom: 20px;
    }
    .card h2 {
      font-size: 15px; font-weight: 700; margin-bottom: 14px;
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
    }
    .finding {
      border: 1px solid var(--border); background: var(--surface-2);
      border-radius: 10px; padding: 14px; margin-bottom: 12px;
    }
    .finding.is-ai { border-left: 3px solid var(--ai); }
    .finding-top { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
    .badges-left { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .badge {
      display: inline-block; padding: 2px 8px; border-radius: 6px;
      font-size: 11px; font-weight: 700; text-transform: uppercase;
    }
    .b-crit { background: var(--crit-bg); color: var(--crit); border: 1px solid rgba(239,68,68,0.35); }
    .b-warn { background: var(--warn-bg); color: var(--warn); border: 1px solid rgba(245,158,11,0.35); }
    .b-ai { background: var(--ai-bg); color: #ddd6fe; border: 1px solid rgba(167,139,250,0.4); }
    .finding-title { font-size: 14px; font-weight: 700; margin-bottom: 6px; }
    .finding-desc { font-size: 13px; color: var(--muted); margin-bottom: 10px; }
    .docs-ref {
      font-size: 12px; color: var(--text); background: var(--bg);
      border: 1px dashed var(--border); border-radius: 8px; padding: 10px 12px; margin-bottom: 10px;
    }
    .docs-ref-title {
      font-weight: 700; color: var(--accent); margin-bottom: 6px; font-size: 11px;
      text-transform: uppercase; letter-spacing: 0.04em;
    }
    .doc-lines {
      list-style: none; display: flex; flex-direction: column; gap: 5px;
    }
    .doc-lines li {
      padding: 5px 8px; border-radius: 6px; background: var(--surface-2);
      border-left: 3px solid var(--warn); font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px;
    }
    .check-group { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; }
    .check-group label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
    .ok-item {
      padding: 10px 12px; border-radius: 8px; background: var(--surface-2);
      border-left: 3px solid var(--ok); margin-bottom: 10px; font-size: 13px;
    }
    .ok-item.is-ai { border-left-color: var(--ai); }
    .ok-item strong { display: block; margin-bottom: 2px; }
    .ok-item span { color: var(--muted); font-size: 12px; }
    .table-wrap { overflow-x: auto; max-height: 440px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border-bottom: 1px solid var(--border); padding: 9px 10px; text-align: left; white-space: nowrap; }
    th { color: var(--muted); font-weight: 700; background: var(--surface-2); position: sticky; top: 0; }
    .cell-diff {
      background: var(--crit-bg); color: #fca5a5; font-weight: 700;
      border-left: 3px solid var(--crit);
    }
    .cell-warn {
      background: var(--warn-bg); color: #fcd34d; font-weight: 600;
      border-left: 3px solid var(--warn);
    }
    .draft-box {
      width: 100%; min-height: 210px; background: var(--bg); color: var(--text);
      border: 1px solid var(--border); border-radius: 10px; padding: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; margin-top: 10px;
      line-height: 1.45;
    }
    .decl-preview {
      background: #ffffff;
      color: #111827;
      border: 1px solid rgba(34, 197, 94, 0.5);
      border-radius: 10px;
      padding: 24px 28px;
      margin-top: 12px;
      font-family: "Times New Roman", Times, Georgia, serif;
      font-size: 13.5px;
      line-height: 1.45;
      max-height: 620px;
      overflow-y: auto;
    }
    .decl-preview table {
      width: 100%;
      border-collapse: collapse;
      margin: 10px 0 14px 0;
      font-size: 12.5px;
    }
    .decl-preview th, .decl-preview td {
      border: 1px solid #1f2937;
      padding: 6px 8px;
      color: #111827;
      background: #ffffff;
      white-space: normal;
      position: static;
      vertical-align: top;
    }
    .decl-preview th {
      background: #e5e7eb;
      font-weight: 700;
      text-align: center;
    }
    .modal-backdrop {
      position: fixed; inset: 0; background: rgba(4, 7, 13, 0.78);
      display: none; align-items: center; justify-content: center; padding: 20px; z-index: 90;
    }
    .modal {
      width: 100%; max-width: 780px; background: var(--surface);
      border: 1px solid var(--border); border-radius: 14px; padding: 20px 24px;
    }
    .modal h3 { font-size: 16px; margin-bottom: 6px; }
    .modal p { font-size: 13px; color: var(--muted); margin-bottom: 12px; }
    .modal textarea {
      width: 100%; min-height: 240px; background: var(--bg); color: var(--text);
      border: 1px solid var(--border); border-radius: 10px; padding: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px;
    }
    .modal-actions {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
      gap: 10px; margin-top: 12px;
    }
    .toast {
      position: fixed; bottom: 20px; right: 20px; background: var(--ok); color: #052e16;
      font-weight: 700; padding: 10px 16px; border-radius: 8px; font-size: 13px; display: none; z-index: 99;
    }
    @media print {
      body { background: #fff; color: #000; padding: 0; }
      .header-actions, .toolbar, button, .check-group, .modal-backdrop { display: none !important; }
      .card, header, .kpi, .finding, .ai-summary-card { background: #fff; border-color: #cbd5e1; color: #000; }
      .finding-desc, .meta, .ok-item span, .kpi-sub { color: #334155; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <div class="eyebrow">Painel de Pr\u00e9-Conformidade - SEI Extractor v5.2</div>
        <h1>Processo SEI n\u00ba ${escHtml(auditData.processo)}</h1>
        <div class="meta">
          <span><strong>Contrato:</strong> ${escHtml(auditData.contrato)}</span>
          <span><strong>Contratada:</strong> ${escHtml(auditData.contratada)}</span>
          <span><strong>Objeto:</strong> ${escHtml(auditData.objetoResumo)}</span>
          <span><strong>Valor Refer\u00eancia:</strong> ${escHtml(auditData.valorRef)}</span>
          <span><strong>Gerado em:</strong> ${new Date().toLocaleString("pt-BR")}</span>
        </div>
      </div>
      <div class="header-actions">
        <button class="ai-btn" onclick="abrirModalIA()">Importar Pente-Fino (IA)</button>
        <button onclick="copiarPromptIA()">Copiar Prompt de Auditoria</button>
        <button class="ok-btn" onclick="copiarDeclaracaoHtml()">Copiar Declara\u00e7\u00e3o (Tabela HTML p/ SEI)</button>
        <button class="primary" onclick="copiarMinuta()">Copiar Minuta de Dilig\u00eancia</button>
        <button onclick="window.print()">Imprimir / Salvar PDF</button>
      </div>
    </header>

    <div class="ai-summary-card" id="aiSummaryCard">
      <div class="ai-summary-head">
        <span>Parecer Preliminar do Pente-Fino (IA)</span>
        <button style="padding:4px 10px;font-size:11px;" onclick="limparDadosIA()">Remover Dados da IA</button>
      </div>
      <div class="ai-summary-text" id="aiSummaryText"></div>
    </div>

    <section class="kpis" id="kpis"></section>

    <div class="toolbar">
      <div class="filters">
        <button class="chip active" onclick="setFilter('ALL', this)">Todos os Achados</button>
        <button class="chip" onclick="setFilter('CRIT', this)">Cr\u00edticos / Sem Leitura</button>
        <button class="chip" onclick="setFilter('WARN', this)">Diverg\u00eancias / Aten\u00e7\u00e3o</button>
        <button class="chip" onclick="setFilter('IA', this)">Somente Pente-Fino IA</button>
        <button class="chip" onclick="setFilter('PEND', this)">Pendentes de Confer\u00eancia</button>
      </div>
      <input id="searchInput" class="search" type="text" placeholder="Filtrar por documento, ID SEI, placa, chassi..." oninput="renderFindings()" />
    </div>

    <div class="grid-2">
      <div class="card">
        <h2>
          <span>Pontos de Aten\u00e7\u00e3o &amp; Onde Conferir no SEI</span>
          <span style="font-size:12px;color:var(--muted);font-weight:500;">Progresso salvo no navegador</span>
        </h2>
        <div id="findingsList"></div>
      </div>

      <div>
        <div class="card">
          <h2><span>O que Est\u00e1 Consistente na Extra\u00e7\u00e3o</span></h2>
          <div id="okList"></div>
        </div>

        <div class="card">
          <h2>
            <span>Minuta Pr\u00e9via de Dilig\u00eancia / An\u00e1lise</span>
            <button style="padding:5px 10px;font-size:11px;" onclick="copiarMinuta()">Copiar Minuta</button>
          </h2>
          <p style="font-size:12px;color:var(--muted);">Inclui automaticamente os itens marcados como "Incluir na dilig\u00eancia".</p>
          <textarea id="draftText" class="draft-box"></textarea>
        </div>
      </div>
    </div>

    <div class="card">
      <h2>
        <span>Modelo Preenchido: Declara\u00e7\u00e3o de Conformidade (IN CGE n\u00ba 03/2026) - Com Tabela HTML para o SEI</span>
        <button class="ok-btn" style="padding:6px 12px;font-size:12px;" onclick="copiarDeclaracaoHtml()">Copiar Declara\u00e7\u00e3o Formatada (Ctrl+V no SEI)</button>
      </h2>
      <p style="font-size:12px;color:var(--muted);">Clique no bot\u00e3o verde acima e cole direto dentro do editor do SEI (<code>Ctrl + V</code>): a tabela do checklist e a formata\u00e7\u00e3o j\u00e1 v\u00e3o prontas para voc\u00ea editar os achados l\u00e1 dentro.</p>
      <div id="declPreview" class="decl-preview" contenteditable="true"></div>
    </div>

    <div class="card" id="itemsCard" style="display:none;">
      <h2><span>Cruzamento de Bens / Ve\u00edculos Identificados (Placas, Chassis e Ano-Modelo)</span></h2>
      <div class="table-wrap"><table id="itemsTable"></table></div>
    </div>

    <div class="card">
      <h2><span>Mapa Completo dos Documentos Extra\u00eddos</span></h2>
      <div class="table-wrap"><table id="docsTable"></table></div>
    </div>
  </div>

  <div class="modal-backdrop" id="modalIA" onclick="if(event.target===this) fecharModalIA()">
    <div class="modal">
      <h3>Importar Pente-Fino da IA (JSON)</h3>
      <p>Cole abaixo a resposta JSON gerada pela IA a partir do arquivo <code>.txt</code> extra\u00eddo (pode colar mesmo com crases <code>\`\`\`json</code>) ou selecione um arquivo <code>.json</code>.</p>
      <textarea id="jsonInputIA" placeholder='{"resumoAnalise": "...", "achadosIA": [...], "itensConformesIA": [...]}'></textarea>
      <div class="modal-actions">
        <div>
          <input type="file" id="fileInputIA" accept=".json,.txt" style="font-size:12px;color:var(--muted);" onchange="lerArquivoIA(event)" />
        </div>
        <div style="display:flex;gap:8px;">
          <button onclick="fecharModalIA()">Cancelar</button>
          <button class="primary" onclick="aplicarJsonIA()">Integrar ao Painel</button>
        </div>
      </div>
    </div>
  </div>

  <div class="toast" id="toast">Copiado!</div>

  <script>
    const BASE_AUDIT_DATA = ${JSON.stringify(auditData, null, 2)};
    const STORAGE_KEY = "sei_preconf_" + BASE_AUDIT_DATA.processo;
    const AI_STORAGE_KEY = "sei_preconf_ia_" + BASE_AUDIT_DATA.processo;
    let state = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    let aiData = JSON.parse(localStorage.getItem(AI_STORAGE_KEY) || "null");
    let currentFilter = "ALL";
    let ultimaDeclaracaoTexto = "";

    const PROMPT_AUDITORIA = [
      "Atue como Analista de Controle Interno da Pol\\u00edcia Militar do Estado do Acre (USCI/PMAC), aplicando a Lei Federal n\\u00ba 14.133/2021, o Decreto Estadual n\\u00ba 11.762/2025, a Portaria PMAC n\\u00ba 01/2026 e a IN CGE n\\u00ba 03/2026.",
      "",
      "Analise o arquivo .txt anexo contendo os documentos extra\\u00eddos de um processo administrativo do SEI-AC e fa\\u00e7a um pente-fino t\\u00e9cnico de pr\\u00e9-conformidade para liquida\\u00e7\\u00e3o/pagamento.",
      "",
      "Verifique obrigatoriamente:",
      "1. Instru\\u00e7\\u00e3o e compet\\u00eancia (Contrato/Ata/Ades\\u00e3o, Empenho, Ordem de Fornecimento/Servi\\u00e7o, NF/DANFE, Atesto, TRP, TRD, Relat\\u00f3rio de Fiscaliza\\u00e7\\u00e3o, Certid\\u00f5es Fiscal/Trabalhista/FGTS e manifesta\\u00e7\\u00f5es t\\u00e9cnicas).",
      "2. Coer\\u00eancia do objeto e especifica\\u00e7\\u00f5es (marca, modelo, quantidade, descri\\u00e7\\u00e3o, prospecto t\\u00e9cnico, garantia, erratas e carta de corre\\u00e7\\u00e3o).",
      "3. Execu\\u00e7\\u00e3o e prazos (entregas, pedidos de dila\\u00e7\\u00e3o, justificativas e vig\\u00eancia).",
      "4. Conformidade financeira e fiscal (valores, CNPJ, reten\\u00e7\\u00f5es IRRF/INSS/ISS ou Simples Nacional, validade das certid\\u00f5es e documentos sem texto/OCR).",
      "5. Ressalvas e pend\\u00eancias registradas em despachos, pareceres t\\u00e9cnicos ou recebimentos sem saneamento comprovado.",
      "",
      "Regras estritas: baseie-se exclusivamente no .txt, cite sempre Doc. X, t\\u00edtulo e ID SEI, e responda SOMENTE com um JSON v\\u00e1lido no formato:",
      "{",
      '  "resumoAnalise": "S\\u00edntese objetiva em 2 a 4 linhas.",',
      '  "achadosIA": [',
      "    {",
      '      "id": "IA-01",',
      '      "sev": "CRIT",',
      '      "label": "IA - Categoria",',
      '      "titulo": "T\\u00edtulo curto da inconsist\\u00eancia",',
      '      "desc": "Explica\\u00e7\\u00e3o t\\u00e9cnica comparando os documentos.",',
      '      "docs": "Conferir no SEI:",',
      '      "docsLista": ["Doc. X - T\\u00edtulo | ID SEI: 00000000"],',
      '      "diligencia": "Reda\\u00e7\\u00e3o formal do item para minuta de dilig\\u00eancia."',
      "    }",
      "  ],",
      '  "itensConformesIA": [',
      '    { "titulo": "Ponto validado", "detalhe": "Documentos e evid\\u00eancias." }',
      "  ]",
      "}"
    ].join("\\n");

    function showToast(msg) {
      const toast = document.getElementById("toast");
      toast.textContent = msg;
      toast.style.display = "block";
      setTimeout(() => { toast.style.display = "none"; }, 2600);
    }

    function escHtmlHtml(s) {
      return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function getMergedFindings() {
      const base = (BASE_AUDIT_DATA.findings || []).map(f => ({ ...f, origem: f.origem || "SCRIPT" }));
      const ia = (aiData?.achadosIA || []).map((f, idx) => ({
        id: f.id || ("IA-" + String(idx + 1).padStart(2, "0")),
        sev: (f.sev === "CRIT" || f.sev === "WARN") ? f.sev : "WARN",
        origem: "IA",
        label: f.label || "IA - Pente-Fino",
        titulo: f.titulo || "Apontamento da IA",
        desc: f.desc || "",
        docs: f.docs || "Conferir no SEI:",
        docsLista: Array.isArray(f.docsLista) ? f.docsLista : [],
        diligencia: f.diligencia || f.titulo || ""
      }));
      return [...ia, ...base];
    }

    function getMergedOkItems() {
      const base = (BASE_AUDIT_DATA.okItems || []).map(o => ({ ...o, origem: "SCRIPT" }));
      const ia = (aiData?.itensConformesIA || []).map(o => ({ ...o, origem: "IA" }));
      return [...ia, ...base];
    }

    function getItemState(id) {
      if (!state[id]) state[id] = { checked: false, diligencia: true };
      return state[id];
    }
    function saveState() {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      renderKPIs();
      gerarMinuta();
      gerarDeclaracaoConformidade();
    }
    function toggleCheck(id) {
      const s = getItemState(id);
      s.checked = !s.checked;
      saveState();
      renderFindings();
    }
    function toggleDiligencia(id) {
      const s = getItemState(id);
      s.diligencia = !s.diligencia;
      saveState();
    }
    function setFilter(f, btn) {
      currentFilter = f;
      document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
      btn.classList.add("active");
      renderFindings();
    }

    function renderAISummary() {
      const card = document.getElementById("aiSummaryCard");
      const txt = document.getElementById("aiSummaryText");
      if (aiData && aiData.resumoAnalise) {
        txt.textContent = aiData.resumoAnalise;
        card.style.display = "block";
      } else {
        card.style.display = "none";
      }
    }

    function renderKPIs() {
      const allFindings = getMergedFindings();
      const allOk = getMergedOkItems();
      const critCount = allFindings.filter(f => f.sev === "CRIT").length;
      const warnCount = allFindings.filter(f => f.sev === "WARN").length;
      const iaCount = allFindings.filter(f => f.origem === "IA").length;
      const checkedCount = allFindings.filter(f => getItemState(f.id).checked).length;

      document.getElementById("kpis").innerHTML = \`
        <div class="kpi">
          <div class="kpi-label">Documentos na \u00c1rvore</div>
          <div class="kpi-val">\${BASE_AUDIT_DATA.docsTotal}</div>
          <div class="kpi-sub">\${BASE_AUDIT_DATA.docsSemTexto} sem texto/OCR completo</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Alertas Cr\u00edticos</div>
          <div class="kpi-val c-crit">\${critCount}</div>
          <div class="kpi-sub">Confer\u00eancia priorit\u00e1ria no SEI</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Pontos de Aten\u00e7\u00e3o</div>
          <div class="kpi-val c-warn">\${warnCount}</div>
          <div class="kpi-sub">Diverg\u00eancias ou erros materiais</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Achados Pente-Fino IA</div>
          <div class="kpi-val c-ai">\${iaCount}</div>
          <div class="kpi-sub">\${iaCount ? "An\u00e1lise sem\u00e2ntica integrada" : "Clique em Importar Pente-Fino"}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Itens Conformes</div>
          <div class="kpi-val c-ok">\${allOk.length}</div>
          <div class="kpi-sub">Valida\u00e7\u00f5es OK (Script + IA)</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Conferidos pelo Analista</div>
          <div class="kpi-val c-ok">\${checkedCount} / \${allFindings.length}</div>
          <div class="kpi-sub">Checklist interativo</div>
        </div>
      \`;
    }

    function renderFindings() {
      const q = document.getElementById("searchInput").value.trim().toLowerCase();
      const list = document.getElementById("findingsList");
      const allFindings = getMergedFindings();
      const filtered = allFindings.filter(f => {
        const s = getItemState(f.id);
        if (currentFilter === "CRIT" && f.sev !== "CRIT") return false;
        if (currentFilter === "WARN" && f.sev !== "WARN") return false;
        if (currentFilter === "IA" && f.origem !== "IA") return false;
        if (currentFilter === "PEND" && s.checked) return false;
        if (!q) return true;
        const extraDocs = (f.docsLista || []).join(" ");
        return (f.titulo + " " + f.desc + " " + f.docs + " " + extraDocs).toLowerCase().includes(q);
      });

      if (!filtered.length) {
        list.innerHTML = '<p style="color:var(--muted);font-size:13px;">Nenhum ponto de aten\u00e7\u00e3o para o filtro selecionado.</p>';
        return;
      }

      list.innerHTML = filtered.map(f => {
        const s = getItemState(f.id);
        const badgeClass = f.sev === "CRIT" ? "b-crit" : "b-warn";
        const aiBadge = f.origem === "IA" ? '<span class="badge b-ai">Pente-Fino IA</span>' : "";
        const listaHtml = (f.docsLista && f.docsLista.length)
          ? \`<ul class="doc-lines">\${f.docsLista.map(line => \`<li>\${escHtmlHtml(line)}</li>\`).join("")}</ul>\`
          : "";
        return \`
          <div class="finding \${f.origem === "IA" ? "is-ai" : ""}">
            <div class="finding-top">
              <div class="badges-left">
                \${aiBadge}
                <span class="badge \${badgeClass}">\${escHtmlHtml(f.label)}</span>
              </div>
              <span style="font-size:12px;color:var(--muted);">\${escHtmlHtml(f.id)}</span>
            </div>
            <div class="finding-title">\${escHtmlHtml(f.titulo)}</div>
            <div class="finding-desc">\${escHtmlHtml(f.desc)}</div>
            <div class="docs-ref">
              <div class="docs-ref-title">\${escHtmlHtml(f.docs)}</div>
              \${listaHtml}
            </div>
            <div class="check-group">
              <label><input type="checkbox" \${s.checked ? "checked" : ""} onchange="toggleCheck('\${f.id}')" /> Conferido no SEI</label>
              <label><input type="checkbox" \${s.diligencia ? "checked" : ""} onchange="toggleDiligencia('\${f.id}')" /> Incluir na dilig\u00eancia</label>
            </div>
          </div>
        \`;
      }).join("");
    }

    function renderOkList() {
      const allOk = getMergedOkItems();
      document.getElementById("okList").innerHTML = allOk.map(o => \`
        <div class="ok-item \${o.origem === "IA" ? "is-ai" : ""}">
          <strong>\${o.origem === "IA" ? "[IA] " : ""}\${escHtmlHtml(o.titulo)}</strong>
          <span>\${escHtmlHtml(o.detalhe)}</span>
        </div>
      \`).join("");
    }

    function renderItemsTable() {
      if (!BASE_AUDIT_DATA.items || !BASE_AUDIT_DATA.items.length) return;
      document.getElementById("itemsCard").style.display = "block";
      document.getElementById("itemsTable").innerHTML = \`
        <thead>
          <tr>
            <th>Item</th><th>Placa</th><th>Chassi(s) e Contagem</th>
            <th>Ano Fab/Mod</th><th>Docs SEI</th><th>Diagn\u00f3stico</th>
          </tr>
        </thead>
        <tbody>
          \${BASE_AUDIT_DATA.items.map(r => \`
            <tr>
              <td><strong>\${r.item}</strong></td>
              <td><strong>\${r.placa}</strong></td>
              <td class="\${r.diffChassi ? "cell-diff" : ""}">\${r.chassis}</td>
              <td class="\${r.diffAno ? "cell-warn" : ""}">\${r.anos}</td>
              <td>\${r.docsRef}</td>
              <td class="\${r.diffChassi ? "cell-diff" : (r.diffAno ? "cell-warn" : "")}">\${r.obs}</td>
            </tr>
          \`).join("")}
        </tbody>
      \`;
    }

    function renderDocsTable() {
      document.getElementById("docsTable").innerHTML = \`
        <thead>
          <tr>
            <th>#</th><th>Documento na \u00c1rvore</th><th>C\u00f3d. SEI</th><th>ID Interno</th>
            <th>Tipo</th><th>Status</th><th>Chars</th><th>Arquivo Baixado</th>
          </tr>
        </thead>
        <tbody>
          \${BASE_AUDIT_DATA.documentos.map(d => \`
            <tr>
              <td>\${d.n}</td>
              <td>\${escHtmlHtml(d.titulo)}</td>
              <td><strong>\${escHtmlHtml(d.codigoSei)}</strong></td>
              <td>\${escHtmlHtml(d.idDocumento)}</td>
              <td>\${escHtmlHtml(d.tipo)}</td>
              <td class="\${d.alerta ? "cell-warn" : ""}">\${escHtmlHtml(d.status)}</td>
              <td>\${d.chars.toLocaleString("pt-BR")}</td>
              <td>\${escHtmlHtml(d.baixado)}</td>
            </tr>
          \`).join("")}
        </tbody>
      \`;
    }

    function gerarMinuta() {
      const selecionados = getMergedFindings().filter(f => getItemState(f.id).diligencia);
      const linhas = selecionados.length
        ? selecionados.map((f, idx) => \`\${idx + 1}. \${f.diligencia}\`)
        : ["Nenhum apontamento selecionado para dilig\u00eancia."];
      document.getElementById("draftText").value = [
        \`PR\u00c9-CONFORMIDADE / DILIG\u00caNCIA - PROCESSO SEI n\u00ba \${BASE_AUDIT_DATA.processo}\`,
        \`Contrato: \${BASE_AUDIT_DATA.contrato} | Contratada: \${BASE_AUDIT_DATA.contratada} | Objeto: \${BASE_AUDIT_DATA.objetoResumo}\`,
        "",
        "Ap\u00f3s an\u00e1lise documental preliminar dos autos, solicitam-se os seguintes esclarecimentos e/ou saneamento:",
        "",
        ...linhas
      ].join("\\n");
    }

    function gerarDeclaracaoConformidade() {
      const preview = document.getElementById("declPreview");
      if (!preview || typeof BASE_AUDIT_DATA === "undefined" || !BASE_AUDIT_DATA) return;

      const ck = BASE_AUDIT_DATA.checklistCge || {};
      const achados = typeof getMergedFindings === "function" ? (getMergedFindings() || []) : [];
      const selecionados = achados.filter(f => {
        if (typeof getItemState !== "function") return true;
        return Boolean(getItemState(f.id)?.diligencia);
      });

      const filtrarApenas = (textoCampo, padraoFonte) => {
        if (typeof textoCampo !== "string" || !textoCampo.trim()) return "";
        try {
          const rxFiltro = new RegExp(padraoFonte, "i");
          const partes = textoCampo
            .split(/[;\\n\\r]+/)
            .map(p => p.trim())
            .filter(Boolean);
          return partes.filter(p => rxFiltro.test(p)).join("; ");
        } catch (_) {
          return "";
        }
      };

      const extrairCodigos = textoCampo => {
        if (typeof textoCampo !== "string" || !textoCampo.trim()) return "";
        const rx = /\\((\\d{7,10})\\)/g;
        const codigos = [];
        let m;
        while ((m = rx.exec(textoCampo)) !== null) {
          codigos.push(m[1]);
        }
        return [...new Set(codigos)].map(c => \`(SEI \${c})\`).join(", ");
      };

      const acharObsPorTermo = padraoFonte => {
        try {
          const rx = new RegExp(padraoFonte, "i");
          const m = selecionados.find(f => rx.test(\`\${f.titulo || ""} \${f.desc || ""} \${f.label || ""}\`));
          return m ? (m.titulo || "") : "";
        } catch (_) {
          return "";
        }
      };

      const neLimpa = filtrarApenas(ck.empenho, "\\\\bempenho\\\\b") || "[N\u00e3o identificado na extra\u00e7\u00e3o \u2014 conferir NE no SEI]";
      const nfLimpa = filtrarApenas(ck.notaFiscal, "nota\\\\s*fiscal|\\\\bnf\\\\b|danfe|carta\\\\s*de\\\\s*corre") || "[N\u00e3o identificada na extra\u00e7\u00e3o \u2014 conferir NF no SEI]";

      const itensChecklist = [
        { rotulo: "Contrato e Termos Aditivos Vigentes", val: ck.contrato, obs: acharObsPorTermo("contrato|substitui|marca") },
        { rotulo: "Publica\u00e7\u00e3o do Extrato do Contrato", val: ck.publicacao, obs: "" },
        { rotulo: "Portaria de Nomea\u00e7\u00e3o do Gestor e Fiscal do Contrato", val: ck.portaria, obs: "" },
        { rotulo: "Nota de Empenho", val: ck.empenho, obs: "" },
        { rotulo: "Ordem de Servi\u00e7o / Entrega", val: ck.ordem, obs: "" },
        { rotulo: "Nota Fiscal da Empresa", val: ck.notaFiscal, obs: acharObsPorTermo("nota fiscal|carta de corre") },
        { rotulo: "Atesto de Nota Fiscal", val: ck.atesto, obs: acharObsPorTermo("atesto") },
        { rotulo: "Termo de Recebimento Provis\u00f3rio (TRP)", val: ck.trp, obs: acharObsPorTermo("provis\u00f3rio|trp") },
        { rotulo: "Termo de Recebimento Definitivo (TRD)", val: ck.trd, obs: acharObsPorTermo("definitivo|trd|prospecto") },
        { rotulo: "Relat\u00f3rio / Parecer de Fiscaliza\u00e7\u00e3o", val: ck.fiscalizacao, obs: acharObsPorTermo("parecer|dtic|fiscaliza") },
        { rotulo: "Certid\u00f5es de Regularidade Fiscal, Trabalhista e FGTS", val: ck.certidoes, obs: acharObsPorTermo("certid|simples|sefaz|ocr") }
      ];

      const linhasTabelaHtml = itensChecklist.map(item => {
        const valorStr = typeof item.val === "string" ? item.val.trim() : "";
        const temDoc = valorStr.length > 0;
        const colSim = temDoc ? "[ X ] Sim" : "[ &nbsp; ] Sim";
        const colNao = "[ &nbsp; ] N\u00e3o";
        const colVerif = temDoc ? "[ &nbsp; ] Conferir" : "[ ? ] Conferir";

        const obsBase = temDoc
          ? escHtmlHtml(valorStr)
          : "<em>N\u00e3o localizado na extra\u00e7\u00e3o autom\u00e1tica (verificar no SEI/anexos)</em>";

        const obsFinal = item.obs
          ? \`\${obsBase}<br/><span style="color:#b91c1c;font-weight:bold;">ATEN\u00c7\u00c3O: \${escHtmlHtml(item.obs)}</span>\`
          : obsBase;

        return \`
          <tr>
            <td style="border:1px solid #000;padding:5px 8px;">\${escHtmlHtml(item.rotulo)}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:center;white-space:nowrap;">\${colSim}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:center;white-space:nowrap;">\${colNao}</td>
            <td style="border:1px solid #000;padding:5px 6px;text-align:center;white-space:nowrap;">\${colVerif}</td>
            <td style="border:1px solid #000;padding:5px 8px;">\${obsFinal}</td>
          </tr>
        \`;
      }).join("");

      const textoOcorrencias = selecionados.length
        ? \`Na pr\u00e9-an\u00e1lise autom\u00e1tica dos autos, foram apontados os seguintes itens para confer\u00eancia, complementa\u00e7\u00e3o ou saneamento pelo analista antes da conclus\u00e3o: \${selecionados.map(f => \`\${f.titulo || "Item"} (\${f.diligencia || f.desc || "conferir nos autos"})\`).join("; ")}.\`
        : "N\u00e3o foram apontadas ocorr\u00eancias ou ressalvas autom\u00e1ticas na pr\u00e9-an\u00e1lise; conferir integralmente os autos no SEI antes de firmar a declara\u00e7\u00e3o definitiva.";

      const codEmpenho = extrairCodigos(ck.empenho) || "[CONFERIR SEI NE]";
      const codNf = extrairCodigos(ck.notaFiscal) || "[CONFERIR SEI NF]";
      const codOrdem = extrairCodigos(ck.ordem) || "[CONFERIR SEI OS/OE]";
      const valorSemPrefixo = String(BASE_AUDIT_DATA.valorRef || "[CONFERIR VALOR]").replace(/^R\\$\\s*/, "");

      const conclusaoTexto = selecionados.length
        ? \`RASCUNHO DE PR\u00c9-AN\u00c1LISE \u2014 Existem pend\u00eancias/pontos de aten\u00e7\u00e3o assinalados no item 2 que exigem confer\u00eancia, saneamento ou registro expresso de ressalva pelo Controle Interno antes de qualquer manifesta\u00e7\u00e3o conclusiva quanto \u00e0 conformidade da despesa (valor de refer\u00eancia: \${BASE_AUDIT_DATA.valorRef || "[CONFERIR VALOR]"}, interessada: \${BASE_AUDIT_DATA.contratada || "[CONFERIR EMPRESA]"}, CNPJ n\u00ba \${BASE_AUDIT_DATA.cnpjContratada || "[CONFERIR CNPJ]"}).\`
        : \`RASCUNHO DE PR\u00c9-AN\u00c1LISE (SUJEITO \u00c0 CONFER\u00caNCIA INTEGRAL DO ANALISTA) \u2014 Sem alertas autom\u00e1ticos pendentes na extra\u00e7\u00e3o. Revisar e validar expressamente os documentos nos autos antes de declarar a conformidade da despesa referente a \${BASE_AUDIT_DATA.objetoResumo || "[CONFERIR OBJETO]"}, valor de refer\u00eancia de \${BASE_AUDIT_DATA.valorRef || "[CONFERIR VALOR]"}, em favor de \${BASE_AUDIT_DATA.contratada || "[CONFERIR EMPRESA]"}, CNPJ n\u00ba \${BASE_AUDIT_DATA.cnpjContratada || "[CONFERIR CNPJ]"}, nos termos da IN CGE n\u00ba 03/2026.\`;

      const htmlDeclaracao = \`
        <div style="font-family:'Times New Roman',Times,serif;font-size:12pt;color:#000;line-height:1.4;">
          <p style="font-weight:bold;font-size:13pt;margin:0 0 12px 0;">DECLARA\u00c7\u00c3O DE CONFORMIDADE N\u00ba [XXX]/2026/PMAC - CI (RASCUNHO)</p>
          <p style="margin:0 0 12px 0;">
            <strong>Contrato:</strong> \${escHtmlHtml(BASE_AUDIT_DATA.contrato || "[CONFERIR CONTRATO]")}<br/>
            <strong>Empresa Contratada:</strong> \${escHtmlHtml(BASE_AUDIT_DATA.contratada || "[CONFERIR EMPRESA]")}, CNPJ N\u00ba \${escHtmlHtml(BASE_AUDIT_DATA.cnpjContratada || "[CONFERIR CNPJ]")}<br/>
            <strong>Per\u00edodo:</strong> [COMPLEMENTAR PER\u00cdODO / REFER\u00caNCIA]
          </p>
          <p style="text-align:justify;margin:0 0 10px 0;">
            Trata-se de pr\u00e9-an\u00e1lise documental da despesa decorrente do Contrato n\u00ba \${escHtmlHtml(BASE_AUDIT_DATA.contrato || "[CONFERIR CONTRATO]")}, cujo objeto identificado na extra\u00e7\u00e3o \u00e9 \${escHtmlHtml(BASE_AUDIT_DATA.objetoResumo || "[CONFERIR OBJETO]")}, para suporte \u00e0 instru\u00e7\u00e3o na Pol\u00edcia Militar do Estado do Acre (PMAC).
          </p>
          <p style="text-align:justify;margin:0 0 12px 0;">
            Minuta estruturada para apoio \u00e0 confer\u00eancia conforme o Anexo \u00danico da Instru\u00e7\u00e3o Normativa n\u00ba 03/2026 da Controladoria-Geral do Estado do Acre, devendo ser revisada e ajustada diretamente no SEI antes da assinatura.
          </p>
          <p style="font-weight:bold;margin:12px 0 6px 0;">1. CHECKLIST DE VERIFICA\u00c7\u00c3O DOCUMENTAL (IN CGE 03/2026)</p>
          <table style="width:100%;border-collapse:collapse;border:1px solid #000;font-size:10.5pt;margin-bottom:14px;">
            <thead>
              <tr style="background:#e5e7eb;">
                <th style="border:1px solid #000;padding:6px 8px;text-align:left;width:28%;">Documento Requisitado</th>
                <th style="border:1px solid #000;padding:6px 6px;text-align:center;width:24%;" colspan="3">Situa\u00e7\u00e3o na Extra\u00e7\u00e3o / Confer\u00eancia</th>
                <th style="border:1px solid #000;padding:6px 8px;text-align:left;width:48%;">Observa\u00e7\u00e3o</th>
              </tr>
            </thead>
            <tbody>
              \${linhasTabelaHtml}
            </tbody>
          </table>
          <p style="font-weight:bold;margin:12px 0 6px 0;">2. OCORR\u00caNCIAS, RESSALVAS OU PROVID\u00caNCIAS</p>
          <p style="text-align:justify;margin:0 0 12px 0;">\${escHtmlHtml(textoOcorrencias)}</p>
          <p style="font-weight:bold;margin:12px 0 6px 0;">3. DADOS DA NOTA FISCAL, CONTRIBUI\u00c7\u00d5ES E EMPENHO</p>
          <p style="margin:0 0 6px 0;font-size:10.5pt;"><strong>NE extra\u00edda:</strong> \${escHtmlHtml(neLimpa)} | <strong>NF extra\u00edda:</strong> \${escHtmlHtml(nfLimpa)}</p>
          <table style="width:100%;border-collapse:collapse;border:1px solid #000;font-size:10pt;margin-bottom:14px;">
            <thead>
              <tr style="background:#e5e7eb;">
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Vig\u00eancia Contratual</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Objeto/Item</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">OS Entrega/Servi\u00e7o</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Nota Fiscal</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Valor R$</th>
                <th style="border:1px solid #000;padding:5px 6px;text-align:center;">Empenho</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">[CONFERIR VIG\u00caNCIA]</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">\${escHtmlHtml(BASE_AUDIT_DATA.objetoResumo || "[CONFERIR OBJETO]")}</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">\${escHtmlHtml(codOrdem)}</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">\${escHtmlHtml(codNf)}</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:right;">\${escHtmlHtml(valorSemPrefixo)}</td>
                <td style="border:1px solid #000;padding:5px 6px;text-align:center;">\${escHtmlHtml(codEmpenho)}</td>
              </tr>
            </tbody>
          </table>
          <p style="font-weight:bold;margin:14px 0 6px 0;">4. CONCLUS\u00c3O</p>
          <p style="text-align:justify;margin:0 0 12px 0;">\${escHtmlHtml(conclusaoTexto)}</p>
        </div>
      \`;

      preview.innerHTML = htmlDeclaracao;
      ultimaDeclaracaoTexto = preview.innerText;
    }

    function copiarMinuta() {
      const ta = document.getElementById("draftText");
      ta.select();
      navigator.clipboard.writeText(ta.value);
      showToast("Minuta de dilig\u00eancia copiada!");
    }

    async function copiarDeclaracaoHtml() {
      const preview = document.getElementById("declPreview");
      const htmlContent = preview.innerHTML;
      const plainContent = preview.innerText || ultimaDeclaracaoTexto;
      try {
        if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
          const item = new ClipboardItem({
            "text/html": new Blob([htmlContent], { type: "text/html" }),
            "text/plain": new Blob([plainContent], { type: "text/plain" })
          });
          await navigator.clipboard.write([item]);
          showToast("Declara\u00e7\u00e3o com tabela HTML copiada! Cole no SEI (Ctrl+V).");
          return;
        }
      } catch (_) {}
      await navigator.clipboard.writeText(plainContent);
      showToast("Declara\u00e7\u00e3o copiada em texto simples!");
    }

    function copiarPromptIA() {
      navigator.clipboard.writeText(PROMPT_AUDITORIA);
      showToast("Prompt de auditoria copiado! Cole junto com o .txt na IA.");
    }

    function abrirModalIA() {
      document.getElementById("jsonInputIA").value = aiData ? JSON.stringify(aiData, null, 2) : "";
      document.getElementById("modalIA").style.display = "flex";
    }

    function fecharModalIA() {
      document.getElementById("modalIA").style.display = "none";
    }

    function lerArquivoIA(ev) {
      const file = ev.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = e => {
        document.getElementById("jsonInputIA").value = String(e.target?.result || "");
      };
      reader.readAsText(file, "utf-8");
    }

    function aplicarJsonIA() {
      const raw = document.getElementById("jsonInputIA").value.trim();
      if (!raw) {
        alert("Cole o JSON retornado pela IA antes de integrar.");
        return;
      }
      try {
        const limpo = raw
          .replace(/^\\s*\`\`\`(?:json)?\\s*/i, "")
          .replace(/\\s*\`\`\`\\s*$/i, "")
          .trim();
        const parsed = JSON.parse(limpo);
        if (!parsed || typeof parsed !== "object") throw new Error("JSON inv\u00e1lido");
        aiData = {
          resumoAnalise: parsed.resumoAnalise || "",
          achadosIA: Array.isArray(parsed.achadosIA) ? parsed.achadosIA : [],
          itensConformesIA: Array.isArray(parsed.itensConformesIA) ? parsed.itensConformesIA : []
        };
        localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(aiData));
        fecharModalIA();
        renderAll();
        showToast(\`Pente-fino integrado (\${aiData.achadosIA.length} achados da IA)!\`);
      } catch (err) {
        alert("N\u00e3o foi poss\u00edvel ler o JSON. Verifique se o bloco est\u00e1 completo e v\u00e1lido.\\nDetalhe: " + err.message);
      }
    }

    function limparDadosIA() {
      aiData = null;
      localStorage.removeItem(AI_STORAGE_KEY);
      renderAll();
      showToast("Dados da IA removidos deste painel.");
    }

    function renderAll() {
      renderAISummary();
      renderKPIs();
      renderFindings();
      renderOkList();
      renderItemsTable();
      renderDocsTable();
      gerarMinuta();
      gerarDeclaracaoConformidade();
    }

    renderAll();
  <\/script>
</body>
</html>`;

  const links = getLinks();
  if (!links.length) {
    console.warn("Nenhum documento encontrado. Expanda as pastas da arvore do processo.");
    return;
  }

  log(`Processo: ${processoNumero} | Documentos: ${links.length} | Modo binarios: ${CFG.modoDownloadBinarios}`);
  const results = [];

  for (let i = 0; i < links.length; i++) {
    const a = links[i];
    const titulo = clean(a.innerText || a.textContent) || `Documento ${i + 1}`;
    const href = new URL(a.getAttribute("href"), location.href).href;
    const ids = parseIds(href);
    const before = readFrame();

    a.scrollIntoView({ block: "nearest" });
    a.click();

    const state = await waitChange(before);

    const doc = {
      n: i + 1,
      titulo,
      idDocumento: ids.idDocumento,
      idAnexo: ids.idAnexo,
      status: "Pendente",
      tipo: "HTML/SEI",
      integridade: "Nao avaliado",
      chars: 0,
      texto: "",
      urlAnexo: "",
      arquivoBaixado: false,
      paginas: null,
      paginasSemTexto: [],
      erro: ""
    };

    const attachmentUrl = getAttachmentUrl(a, href, state.links);
    doc.urlAnexo = attachmentUrl;

    try {
      const temTextoDireto = state.txt.length > 40 &&
        !/Clique aqui para visualizar o conte\u00fado deste documento em uma nova janela/i.test(state.txt);

      if (temTextoDireto) {
        doc.texto = state.txt;
        doc.chars = state.txt.length;
        doc.status = "OK";
        doc.integridade = "Texto extraido";

      } else if (attachmentUrl) {
        const response = await fetch(attachmentUrl, { credentials: "include" });
        if (!response.ok) throw new Error(`HTTP ${response.status} ao baixar anexo`);

        const buf = await response.arrayBuffer();
        const mime = getMime(buf, response.headers.get("content-type"));
        const ext = extFor(mime);
        const fileName = downloadName(doc, ext);
        const blob = new Blob([buf], { type: mime });

        let outPdf = null;
        if (mime === "application/pdf") {
          outPdf = await extractPdf(buf);
          doc.texto = outPdf.text;
          doc.paginas = outPdf.pages;
          doc.paginasSemTexto = outPdf.emptyPages;
          doc.chars = doc.texto.length;
          doc.tipo = "PDF";
          doc.status = outPdf.emptyPages.length === outPdf.pages ? "PDF sem texto (imagem/escaneado)" : "OK (PDF)";
          doc.integridade = outPdf.emptyPages.length ? "PDF com paginas sem texto" : "Texto extraido";

        } else if (mime === "application/zip" || /wordprocessingml/.test(mime)) {
          doc.texto = await extractDocx(buf);
          doc.chars = doc.texto.length;
          doc.tipo = "DOCX";
          doc.status = "OK (DOCX)";
          doc.integridade = "Texto extraido";

        } else if (mime.startsWith("image/")) {
          doc.tipo = mime;
          doc.status = "Somente imagem (sem OCR)";
          doc.integridade = "Arquivo original necessario para inspecao visual";

        } else {
          doc.tipo = mime;
          doc.status = "Formato nao textual";
          doc.integridade = "Arquivo original necessario para inspecao visual";
        }

        const precisaLerAnexo = mime.startsWith("image/") ||
          (!["application/pdf", "application/zip"].includes(mime) && !/wordprocessingml/.test(mime));
        const semTextoExtraido = (mime === "application/pdf" && outPdf && outPdf.emptyPages.length === outPdf.pages) || doc.chars < 250;

        if (deveBaixarBinario({ precisaLerAnexo, semTextoExtraido, erro: false })) {
          downloadBlob(blob, fileName);
          doc.arquivoBaixado = true;
          doc.nomeArquivo = fileName;
          doc.integridade += " + arquivo baixado";
        }

      } else if (state.txt.length) {
        doc.texto = state.txt;
        doc.chars = state.txt.length;
        doc.status = "Texto parcial/aviso";
        doc.integridade = "Revisao manual necessaria";

      } else {
        doc.status = state.blocked ? "Acesso ao frame bloqueado" : "Sem texto/anexo identificado";
        doc.integridade = "Nao extraido";
      }

    } catch (e) {
      doc.erro = e?.message || String(e);
      doc.status = "ERRO";
      doc.integridade = "Falha na extracao";
      if (attachmentUrl && deveBaixarBinario({ precisaLerAnexo: true, semTextoExtraido: true, erro: true })) {
        try {
          const r2 = await fetch(attachmentUrl, { credentials: "include" });
          if (r2.ok) {
            const b2 = await r2.arrayBuffer();
            const m2 = getMime(b2, r2.headers.get("content-type"));
            const fn2 = downloadName(doc, extFor(m2));
            downloadBlob(new Blob([b2], { type: m2 }), fn2);
            doc.arquivoBaixado = true;
            doc.nomeArquivo = fn2;
          }
        } catch (_) {}
      }
    }

    results.push(doc);
    log(`${i + 1}/${links.length}: ${titulo} - ${doc.status} (${doc.chars} chars)${doc.arquivoBaixado ? ` [baixado: ${doc.nomeArquivo}]` : ""}`);
  }

  window.__seiExtraido = results;

  const counts = {};
  for (const d of results) counts[d.status] = (counts[d.status] || 0) + 1;

  const auditData = analisarPreConformidade(results, processoNumero);
  window.__seiPreConformidade = auditData;

  for (const d of results) {
    if (d.arquivoBaixado && d.nomeArquivo && !d.nomeArquivo.startsWith(auditData.prefixoArquivos)) {
      d.nomeArquivo = `${auditData.prefixoArquivos}___${d.nomeArquivo}`;
    }
  }
  auditData.documentos = results.map(d => ({
    n: d.n,
    titulo: d.titulo,
    idDocumento: d.idDocumento || "-",
    codigoSei: extrairCodigoSeiTitulo(d.titulo) || "-",
    tipo: d.tipo,
    status: d.status,
    chars: d.chars,
    baixado: d.arquivoBaixado ? d.nomeArquivo : "n\u00e3o",
    alerta: d.chars < 250 || d.status === "ERRO" || d.status === "Somente imagem (sem OCR)" || d.status === "PDF sem texto (imagem/escaneado)"
  }));

  const report = {
    versao: VERSION,
    executadoEm: new Date().toISOString(),
    processo: processoNumero,
    urlProcesso: location.href,
    totalDocumentos: results.length,
    arquivosBaixados: results.filter(d => d.arquivoBaixado).length,
    totalCaracteres: results.reduce((s, d) => s + d.chars, 0),
    contagemStatus: counts,
    preConformidade: auditData,
    documentos: results.map(d => ({
      n: d.n,
      titulo: d.titulo,
      idDocumento: d.idDocumento,
      codigoSei: extrairCodigoSeiTitulo(d.titulo),
      idAnexo: d.idAnexo,
      tipo: d.tipo,
      status: d.status,
      integridade: d.integridade,
      chars: d.chars,
      paginas: d.paginas,
      paginasSemTexto: d.paginasSemTexto,
      arquivoBaixado: d.arquivoBaixado,
      nomeArquivo: d.nomeArquivo || "",
      urlAnexo: d.urlAnexo,
      erro: d.erro
    }))
  };

  window.__seiRelatorio = report;

  if (CFG.exportarDashboardHtml) {
    const htmlDashboard = buildDashboardHtml(auditData);
    downloadBlob(
      new Blob([htmlDashboard], { type: "text/html;charset=utf-8" }),
      `${auditData.prefixoArquivos}___sei_pre_conformidade_${safeName(processoNumero)}_v5_2.html`
    );
  }

  if (CFG.exportarTxt) {
    const txt = [
      `SEI EXTRACTOR v${VERSION}`,
      `Executado em: ${report.executadoEm}`,
      `Processo: ${processoNumero}`,
      `Contrato: ${auditData.contrato} | Contratada: ${auditData.contratada} | Objeto: ${auditData.objetoResumo}`,
      `URL: ${report.urlProcesso}`,
      `Total de documentos: ${results.length} | Binarios baixados: ${report.arquivosBaixados}`,
      `Total de caracteres: ${report.totalCaracteres}`,
      `CONTAGEM: ${JSON.stringify(counts, null, 2)}`,
      ...results.map(d => [
        "\n" + "=".repeat(90),
        `DOCUMENTO ${d.n}: ${d.titulo}`,
        `ID documento: ${d.idDocumento || "-"} | Codigo SEI: ${extrairCodigoSeiTitulo(d.titulo) || "-"} | ID anexo: ${d.idAnexo || "-"}`,
        `Tipo: ${d.tipo} | Status: ${d.status} | Integridade: ${d.integridade}`,
        `Caracteres: ${d.chars} | Arquivo baixado: ${d.arquivoBaixado ? d.nomeArquivo : "nao"}`,
        d.paginas ? `Paginas: ${d.paginas} | Sem texto: ${d.paginasSemTexto.join(", ") || "nenhuma"}` : "",
        d.urlAnexo ? `URL do anexo: ${d.urlAnexo}` : "",
        d.erro ? `ERRO: ${d.erro}` : "",
        "\nCONTEUDO:\n" + (d.texto || "[Sem conteudo textual extraido]")
      ].filter(Boolean).join("\n"))
    ].join("\n");

    downloadBlob(
      new Blob([txt], { type: "text/plain;charset=utf-8" }),
      `${auditData.prefixoArquivos}___sei_documentos_extraidos_v5_2.txt`
    );
  }

  if (CFG.exportarJson) {
    downloadBlob(
      new Blob([JSON.stringify(report, null, 2)], { type: "application/json;charset=utf-8" }),
      `${auditData.prefixoArquivos}___sei_relatorio_v5_2.json`
    );
  }

  console.table(results.map(d => ({
    n: d.n,
    documento: d.titulo,
    codigoSei: extrairCodigoSeiTitulo(d.titulo),
    id: d.idDocumento,
    tipo: d.tipo,
    status: d.status,
    chars: d.chars,
    baixado: d.arquivoBaixado ? d.nomeArquivo : "nao",
    erro: d.erro
  })));

  log(`Concluido! Binarios baixados nesta execucao: ${report.arquivosBaixados}/${results.length}.`);
  log("Abra o arquivo HTML gerado para revisar o painel.");

})().catch(e => console.error("[SEI Extractor v5.2] Falha geral:", e));
