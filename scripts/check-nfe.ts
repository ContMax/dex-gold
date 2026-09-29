// Check mínimo do leitor de NF-e: node --experimental-strip-types scripts/check-nfe.ts
// Dados sintéticos: CNPJ, CPF e nomes fictícios. Nota real de cliente não entra no repo.
import assert from "node:assert/strict";
import { formaRecebimentoDoTPag, lerXmlNfe, rotuloTPag, parseDanfe, parseNfeXml, pesoEmGramas, validarChave } from "../src/lib/nfe.ts";

const CHAVE = "43260811222333000181550010000001231123456781";

// Dígito verificador
assert.equal(validarChave(CHAVE), true);
assert.equal(validarChave(CHAVE.slice(0, 43) + "0"), false);
assert.equal(validarChave("123"), false);

// Peso: a nota do Bling declara a joia em KG
assert.equal(pesoEmGramas("KG", 0.0102), 10.2);
assert.equal(pesoEmGramas("g", 3.1), 3.1);
assert.equal(pesoEmGramas("UN", 1), null);

// XML autorizado (nfeProc), com namespace, entidade escapada e dois itens
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<ide><cUF>43</cUF><natOp>Entrada</natOp><mod>55</mod><serie>1</serie><nNF>123</nNF><dhEmi>2026-08-10T13:15:01-03:00</dhEmi><tpNF>0</tpNF></ide>
<emit><CNPJ>11222333000181</CNPJ><xNome>Empresa Teste Ltda</xNome></emit>
<dest><CPF>12345678909</CPF><xNome>Fulana de Teste &amp; Silva</xNome><enderDest><xLgr>Rua Um</xLgr><nro>72</nro><xBairro>Centro</xBairro><xMun>Porto Alegre</xMun><UF>RS</UF><CEP>90450000</CEP></enderDest></dest>
<det nItem="1"><prod><xProd>JOIAS DIVERSAS COMPOSTAS POR METAIS NOBRES</xProd><uCom>KG</uCom><qCom>0.0102</qCom><vProd>3700.00</vProd></prod></det>
<det nItem="2"><prod><xProd>OUTRAS PECAS</xProd><uCom>KG</uCom><qCom>0.0050</qCom><vProd>300.00</vProd></prod></det>
<total><ICMSTot><vProd>4000.00</vProd><vNF>4000.00</vNF></ICMSTot></total>
<pag><detPag><tPag>17</tPag><vPag>4000.00</vPag></detPag></pag>
</infNFe></NFe><protNFe><infProt><chNFe>${CHAVE}</chNFe></infProt></protNFe></nfeProc>`;

const x = parseNfeXml(xml);
assert.equal(x.chave, CHAVE);
assert.equal(x.numero, "123");
assert.equal(x.serie, "1");
assert.equal(x.tipo, "entrada");
assert.equal(x.dataEmissao, "2026-08-10");
assert.equal(x.emitCnpj, "11222333000181");
assert.equal(x.destDocumento, "12345678909");
assert.equal(x.destNome, "Fulana de Teste & Silva");
assert.deepEqual(x.endereco, { logradouro: "Rua Um", numero: "72", complemento: null, bairro: "Centro", cidade: "Porto Alegre", uf: "RS", cep: "90450000" });
assert.equal(x.valor, 4000);
assert.equal(x.pesoG, 15.2);
assert.equal(x.formaPagamento, "pix");
assert.deepEqual(x.avisos, []);

// Nota de saída e sem protocolo: chave pelo atributo Id
const saida = parseNfeXml(xml.replace("<tpNF>0</tpNF>", "<tpNF>1</tpNF>").replace(/<protNFe>[\s\S]*<\/protNFe>/, ""));
assert.equal(saida.tipo, "saida");
assert.equal(saida.chave, CHAVE);

// Venda (saída): itens em UN, desconto, frete, parcelas e forma de recebimento
const venda = lerXmlNfe(`<nfeProc><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<ide><nNF>77</nNF><serie>1</serie><dhEmi>2026-09-15T10:00:00-03:00</dhEmi><tpNF>1</tpNF><finNFe>1</finNFe></ide>
<emit><CNPJ>11222333000181</CNPJ></emit>
<dest><CNPJ>99888777000166</CNPJ><xNome>Loja Cliente Ltda</xNome></dest>
<det nItem="1"><prod><xProd>ANEL OURO 18K</xProd><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>1500.0000000000</vUnCom><vProd>3000.00</vProd></prod></det>
<det nItem="2"><prod><xProd>CORRENTE</xProd><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>800.00</vUnCom><vProd>800.00</vProd></prod></det>
<total><ICMSTot><vProd>3800.00</vProd><vDesc>100.00</vDesc><vFrete>50.00</vFrete><vSeg>0.00</vSeg><vOutro>0.00</vOutro><vNF>3750.00</vNF></ICMSTot></total>
<cobr><dup><nDup>001</nDup><dVenc>2026-10-15</dVenc><vDup>1875.00</vDup></dup><dup><nDup>002</nDup><dVenc>2026-11-15</dVenc><vDup>1875.00</vDup></dup></cobr>
<pag><detPag><tPag>15</tPag><vPag>3750.00</vPag></detPag></pag>
</infNFe></NFe></nfeProc>`);
assert.equal(venda.tipo, "saida");
assert.equal(venda.finalidade, "1");
assert.equal(venda.destDocumento, "99888777000166");
assert.deepEqual(venda.itens, [
  { descricao: "ANEL OURO 18K", quantidade: 2, unidade: "UN", valorUnitario: 1500, valorTotal: 3000 },
  { descricao: "CORRENTE", quantidade: 1, unidade: "UN", valorUnitario: 800, valorTotal: 800 },
]);
assert.equal(venda.desconto, 100);
assert.equal(venda.acrescimos, 50);
assert.equal(venda.valor, 3750);
assert.deepEqual(venda.parcelas, [{ vencimento: "2026-10-15", valor: 1875 }, { vencimento: "2026-11-15", valor: 1875 }]);
assert.equal(formaRecebimentoDoTPag(venda.tPags), "boleto");
assert.equal(formaRecebimentoDoTPag(["99"]), "outro");
assert.deepEqual(venda.avisos, []); // item em UN não é aviso na venda

assert.equal(rotuloTPag("99"), "99 – Outros");
assert.equal(rotuloTPag("17"), "17 – PIX");

// Complementar de valor (acerto da refinaria): item simbólico em KG, com valor
const compl = lerXmlNfe(`<nfeProc><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<ide><nNF>78</nNF><dhEmi>2026-09-14T09:00:00-03:00</dhEmi><tpNF>1</tpNF><finNFe>2</finNFe></ide>
<emit><CNPJ>11222333000181</CNPJ></emit><dest><CNPJ>99888777000166</CNPJ><xNome>Refinaria Teste</xNome></dest>
<det nItem="1"><prod><xProd>JOIAS DIVERSAS</xProd><uCom>KG</uCom><qCom>0.0001</qCom><vUnCom>55772200.00</vUnCom><vProd>5577.22</vProd></prod></det>
<total><ICMSTot><vProd>5577.22</vProd><vNF>5577.22</vNF></ICMSTot></total>
<pag><detPag><tPag>99</tPag><vPag>5577.22</vPag></detPag></pag>
</infNFe></NFe></nfeProc>`);
assert.equal(compl.finalidade, "2");
assert.equal(compl.itens[0].valorTotal, 5577.22);
assert.deepEqual(compl.tPags, ["99"]);

assert.throws(() => parseNfeXml("<html></html>"), /infNFe/);

// DANFE: células na ordem em que o pdfjs devolve o texto do layout do Bling
const celulas = [
  "NF-e", "Nº 123", "Série 1", "Empresa Teste Ltda", "DANFE", "0-Entrada", "1-Saída", " ", "0",
  "Chave de acesso", CHAVE.replace(/(\d{4})(?=\d)/g, "$1 "),
  "CNPJ", "11.222.333/0001-81",
  "Destinatário/Remetente", "Nome / Razão Social", "Fulana de Teste", "CNPJ/CPF", "123.456.789-09",
  "Inscrição Estadual", "Endereço", "rua um, 72", "Bairro", "centro", "CEP", "90.450-000",
  "Município", "Porto Alegre", "UF", "RS", "Fone/Fax", "Data emissão", "10/08/2026",
  "Valor total dos produtos", "3.700,00", "Valor total da nota", "3.700,00",
  "Transportador/Volumes transportados", "CNPJ/CPF", "Peso bruto", "0,000",
  "Itens da nota fiscal", "Código", "Descrição do produto/serviço", "NCM/SH", "CSOSN", "CFOP", "UN", "Qtde",
  "001", "JOIAS DIVERSAS COMPOSTAS POR METAIS NOBRES", "71131900", "0400", "1.501", "KG", "0,0102", "362.745,1000", "3.700,00",
  "Cálculo do ISSQN",
];
const p = parseDanfe(celulas);
assert.equal(p.chave, CHAVE);
assert.equal(p.numero, "123");
assert.equal(p.tipo, "entrada");
assert.equal(p.dataEmissao, "2026-08-10");
assert.equal(p.emitCnpj, "11222333000181");
assert.equal(p.destDocumento, "12345678909");
assert.equal(p.destNome, "Fulana de Teste");
assert.equal(p.endereco.logradouro, "rua um");
assert.equal(p.endereco.numero, "72");
assert.equal(p.endereco.cep, "90450000");
assert.equal(p.valor, 3700);
assert.equal(p.pesoG, 10.2);
assert.deepEqual(p.avisos, []);

assert.throws(() => parseDanfe(["qualquer", "coisa"]), /Chave de acesso/);

console.log("nfe ok");
