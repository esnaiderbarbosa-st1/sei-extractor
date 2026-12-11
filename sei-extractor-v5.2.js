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
