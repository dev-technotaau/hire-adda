/**
 * A tooltip in a paragraph is `inline`. Without it the tooltip is a block, and
 * a browser closes the paragraph before it: the text falls apart, and on a page
 * drawn by the server React throws the whole page away and draws it again.
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import ts from 'typescript';

const SRC = join(process.cwd(), 'src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx') && !file.includes('__tests__'))
  .map((file) => join(SRC, file));

function blocksInText(file: string): string[] {
  const code = readFileSync(file, 'utf8');
  if (!/<p[\s>]/.test(code) || !code.includes('<Tooltip')) return [];
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const look = (node: ts.Node, inText: boolean) => {
    // What a tag is given (its props) is drawn elsewhere
    if (ts.isJsxAttributes(node)) return;
    if (ts.isJsxElement(node)) {
      const { tagName, attributes } = node.openingElement;
      const name = tagName.getText(source);
      const inline = attributes.properties.some((prop) => prop.name?.getText(source) === 'inline');
      if (inText && name === 'Tooltip' && !inline) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        found.push(`${relative(SRC, file)}:${line + 1}`);
      }
      if (name === 'p') inText = true;
    }
    ts.forEachChild(node, (child) => look(child, inText));
  };
  look(source, false);
  return found;
}

it('is inline in every paragraph', () => {
  expect(files.length).toBeGreaterThan(1_000);
  expect(files.flatMap(blocksInText)).toEqual([]);
});
