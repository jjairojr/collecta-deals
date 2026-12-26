// PR "letra grande 26/12" (G1288-G1316): as classes que só valem com letra grande são as de
// container (@container e @max-[…]:). Tirando-as, o que sobra é o que vale a 100%, e tem de ser
// igual ao de antes. Os testes de antes comparam este texto.
const CLASSE = / ?@container(?![\w-])| ?@max-\[[^\]]+\]:[^\s"'`]+/g;

export function a100(s) {
  return s.replace(CLASSE, "");
}
