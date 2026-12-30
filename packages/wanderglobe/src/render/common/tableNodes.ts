/**
 * The buffers and numbers a world brings to materials that outlive it. A material whose shader reads
 * a world's tables would otherwise be built and compiled again for every world, some ten seconds on
 * Direct3D for the ground, and could not be compiled before the world is there. Here each table has a
 * name, and one node under it: taking the next world's table under the same name gives the same node,
 * which from then on reads the new one, in every shader built with it. three binds the new buffer
 * with the next draw (r187, `Bindings`).
 *
 * Each world's numbers (where a table begins in a shared buffer) are uniforms for the same reason.
 */
import type { StorageBufferAttribute } from 'three/webgpu';
import { storage, uniform } from 'three/tsl';

const readers = {
  vec4: (a: StorageBufferAttribute) => storage(a, 'vec4', a.count).toReadOnly(),
  uint: (a: StorageBufferAttribute) => storage(a, 'uint', a.count).toReadOnly(),
  float: (a: StorageBufferAttribute) => storage(a, 'float', a.count).toReadOnly(),
};
type Readers = typeof readers;
const number = (v: number) => uniform(v);
const index = (v: number) => uniform(v, 'int');

export class TableNodes {
  private readonly tables = new Map<string, { value: unknown }>();
  private readonly numbers = new Map<string, ReturnType<typeof number>>();
  private readonly indices = new Map<string, ReturnType<typeof index>>();

  /** The node that reads `a` under `name`; the buffer it read before is freed. */
  table<T extends keyof Readers>(
    name: string,
    a: StorageBufferAttribute,
    type: T,
  ): ReturnType<Readers[T]> {
    let node = this.tables.get(name);
    if (!node) {
      node = readers[type](a) as { value: unknown };
      this.tables.set(name, node);
    } else if (node.value !== a) {
      const before = node.value as StorageBufferAttribute;
      node.value = a;
      before.dispose();
    }
    return node as ReturnType<Readers[T]>;
  }

  number(name: string, v: number): ReturnType<typeof number> {
    const had = this.numbers.get(name);
    if (had) had.value = v;
    else this.numbers.set(name, number(v));
    return this.numbers.get(name)!;
  }

  index(name: string, v: number): ReturnType<typeof index> {
    const had = this.indices.get(name);
    if (had) had.value = v;
    else this.indices.set(name, index(v));
    return this.indices.get(name)!;
  }
}
