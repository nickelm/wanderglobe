/**
 * Generated shaders inside WGSL's limit on variables (WP-2.153): what `leanPrivateVariables`
 * turns into a `let`, and what it must leave a variable.
 */
import { describe, expect, it } from 'vitest';
import {
  PRIVATE_BYTES_MOST,
  leanPrivateVariables,
  limitsShaderVariables,
  variableBytes,
} from '../src/render/common/shaderVariables';

/** A fragment stage as three writes one: the private variables, then `main` with the body. */
const stage = (types: string[], body: string, functions = '') =>
  `${types.map((t, i) => `var<private> nodeVar${i} : ${t};`).join('\n')}\n${functions}\n` +
  `@fragment\nfn main( @location( 0 ) uv : vec2<f32> ) -> OutputStruct {\n${body}\n\treturn output;\n}\n`;

/** Which variables of a stage of `f32`s became a `let`. */
const lets = (body: string, n = 1, functions = '') =>
  [
    ...leanPrivateVariables(
      stage(
        Array.from({ length: n }, () => 'f32'),
        body,
        functions,
      ),
    ).matchAll(/let (nodeVar\d+) : f32 = /g),
  ].map((m) => m[1]);

describe('shaders inside the limit on variables (WP-2.153)', () => {
  it('turns a variable written once and read after into a let of its type', () => {
    const code = leanPrivateVariables(
      stage(
        ['f32', 'vec3<f32>'],
        '\tnodeVar0 = 0.0;\n\tnodeVar1 = vec3<f32>( nodeVar0 );\n\toutput.color = nodeVar1.x == nodeVar1[ 1 ];',
      ),
    );
    expect(code).not.toContain('var<private>');
    expect(code).toContain('\tlet nodeVar0 : f32 = 0.0;');
    expect(code).toContain('\tlet nodeVar1 : vec3<f32> = vec3<f32>( nodeVar0 );');
  });

  it('takes a read in a block inside the one that wrote it', () => {
    expect(lets('\tnodeVar0 = 1.0;\n\tif ( a ) {\n\t\tx = nodeVar0;\n\t}')).toEqual(['nodeVar0']);
    expect(
      lets(
        '\tfor ( var i : i32 = 0; i < 4; i ++ ) {\n\t\tnodeVar0 = f( i );\n\t\tx += nodeVar0;\n\t}',
      ),
    ).toEqual(['nodeVar0']);
  });

  it.each([
    ['is written twice', '\tnodeVar0 = 1.0;\n\tnodeVar0 = 2.0;\n\tx = nodeVar0;'],
    ['is read outside its block', '\tif ( a ) {\n\t\tnodeVar0 = 1.0;\n\t}\n\tx = nodeVar0;'],
    [
      'is read in the other branch',
      '\tif ( a ) {\n\t\tnodeVar0 = 1.0;\n\t} else {\n\t\tx = nodeVar0;\n\t}',
    ],
    ['is read before it is written', '\tx = nodeVar0;\n\tnodeVar0 = 1.0;'],
    ['reads itself', '\tnodeVar0 = nodeVar0 + 1.0;'],
    ['is added to', '\tnodeVar0 = 1.0;\n\tnodeVar0 += 1.0;'],
    ['is counted up', '\tnodeVar0 = 1.0;\n\tnodeVar0 ++;'],
    ['is written in part', '\tnodeVar0 = f();\n\tnodeVar0.x = 1.0;'],
    ['is written by index', '\tnodeVar0 = f();\n\tnodeVar0[ 1 ] = 1.0;'],
    ['has its address taken', '\tnodeVar0 = 1.0;\n\tf( &nodeVar0 );'],
    ['is written over several lines', '\tnodeVar0 = f(\n\t\t1.0 );\n\tx = nodeVar0;'],
  ])('leaves a variable that %s', (_, body) => {
    expect(lets(body)).toEqual([]);
    expect(leanPrivateVariables(stage(['f32'], body))).toBe(stage(['f32'], body));
  });

  it('leaves what another function reads, and not what it declares itself', () => {
    const body = '\tnodeVar0 = 1.0;\n\tx = nodeVar0;';
    expect(lets(body, 1, 'fn f () -> f32 {\n\treturn nodeVar0;\n}\n')).toEqual([]);
    expect(
      lets(body, 1, 'fn f () -> f32 {\n\tvar nodeVar0 : f32;\n\treturn nodeVar0;\n}\n'),
    ).toEqual(['nodeVar0']);
  });

  it('shares what is left between the private variables and the entry point', () => {
    const n = 600;
    const body = Array.from(
      { length: n },
      (_, i) => `\tnodeVar${i} = vec3<f32>( 1.0 );\n\tnodeVar${i} = nodeVar${i} * 2.0;`,
    ).join('\n');
    const code = stage(
      Array.from({ length: n }, () => 'vec3<f32>'),
      body,
    );
    expect(variableBytes(code).private).toBe(9600);
    const lean = variableBytes(leanPrivateVariables(code));
    expect(lean.private + lean.function).toBe(9600);
    expect(Math.max(lean.private, lean.function)).toBeLessThan(PRIVATE_BYTES_MOST * 0.6);
  });

  it('leaves code that three did not generate', () => {
    const code = '@compute @workgroup_size( 1 )\nfn main() {\n\tvar a = 1.0;\n}\n';
    expect(leanPrivateVariables(code)).toBe(code);
  });

  it('is for WebKit, whatever the browser calls itself', () => {
    expect(limitsShaderVariables('Apple Computer, Inc.')).toBe(true);
    expect(limitsShaderVariables('Google Inc.')).toBe(false);
    expect(limitsShaderVariables('')).toBe(false);
  });
});
