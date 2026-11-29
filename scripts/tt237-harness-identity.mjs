// For duplicate-suite evidence only: match the auditor's literal harness rule.
// Nonliteral, missing, or ambiguous identity has no snapshot and must fail audit.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const name=process.argv[2];
if(!name || !/^[a-zA-Z0-9_-]+$/.test(name)) process.exit(2);
const path=`scripts/${name}.mts`, source=readFileSync(path,'utf8');
const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS), found=[];
function visit(node){
  if(ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text==='makeHarness'){
    if(node.arguments.length!==1 || !ts.isStringLiteral(node.arguments[0])) process.exit(2);
    found.push(node.arguments[0].text);
  }
  ts.forEachChild(node,visit);
}
visit(tree);
if(found.length!==1 || !/^[a-zA-Z0-9_-]+$/.test(found[0])) process.exit(2);
console.log(found[0]);
