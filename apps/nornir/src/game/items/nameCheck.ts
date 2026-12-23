/**
 * Which made-up names will not do (P-051): those with an ugly word in them, in English or one of
 * its neighbors, and those of a real place, person or legend, or near one. The lists are stored
 * encoded so that no file spells them out. They are short: they catch what an invented
 * tongue of short syllables runs into, not everything there is.
 */

/** Anywhere in a name. */
const UGLY =
  'YW5hbCBhbnVzIGFyc2UgYmFzdCBiaXRjaCBibG9lZCBjb2NrIGNvb24gY3JhcCBjdW0gY3VudCBkYW1uIGRpY2sgZGls' +
  'ZG8gZHlrZSBmYWcgZmFubnkgZmFydCBmaWNrIGZ1Y2sgZm90eiBnb29rIGhlaWwgaGl0bCBob21vIGh1cmUgaWRpb3Qg' +
  'amV3IGthY2sga2lrZSBrb3R6IGtyYXAgbGVzYiBtZXJkIG1vcm9uIG11dHQgbmF6aSBuaWcgbnVkZSBvcmdhcyBvcmd5' +
  'IHBha2kgcGVkbyBwZW5pcyBwaXNzIHBvb3AgcG9ybiBwcmljayBwcm9zdCBwdWJlIHB1c3MgcHV0YSBwdXR6IHJhcGUg' +
  'cmFwaSByZXRhciBzY2hlaSBzY2h3IHNjdW0gc2VtZW4gc2V4IHNoYWcgc2hpdCBza2FuayBzbGFnIHNsYXZlIHNsdXQg' +
  'c211dCBzbm90IHNwYXN0IHNwYXogc3Blcm0gc3BpYyB0YXJkIHRpdCB0b3J0dXJlIHRyYW1wIHRyb2lhIHR1cmQgdHdh' +
  'dCB1cmluIHZhZ2kgdnVsdmEgdm9taXQgd2FuayB3aG9yZSB3b2cgaGVsbCBhc3M=';
/** At the start of a name, or the whole of it. */
const REAL =
  'YWJlbCBhZG9sZiBhZnJpY2EgYWxhbiBhbGJlcnQgYWxleGFuZGVyIGFsZ2VyaWEgYW1lcmljYSBhbW9uIGFuZGVycyBh' +
  'bmRyZWFzIGFuZ29sYSBhbmthcmEgYW5uYSBhbnRvbiBhbnViaXMgYXBvbGxvIGFyYWJpYSBhcmVzIGFybm9sZCBhcnRo' +
  'dXIgYXNnYXJkIGFzaWEgYXRoZW4gYXRoZW5hIGF0bGFudGlzIGF1c3RpbiBhdXN0cmlhIGF2YWxvbiBiYWFsIGJhZ2Rh' +
  'ZCBiYWxkZXIgYmFsaSBiYWx0aWMgYmFycnkgYmVyZ2VuIGJlcmxpbiBiZXJuIGJqb3JuIGJvc25pYSBib3N0b24gYnJh' +
  'c2lsIGJyYXppbCBicml0YWluIGJydXNzZWxzIGJ1ZGRoYSBidXJtYSBjYWlybyBjYW5hZGEgY2hpbmEgY2hyaXN0IGN1' +
  'YmEgZGFrYXIgZGFsbGFzIGRhbiBkYW5pZWwgZGFuemlnIGRhcndpbiBkYXZpZCBkZWxoaSBkZW5tYXJrIGRlbnZlciBk' +
  'ZXJieSBkaWFuYSBkb2hhIGRvbmFsZCBkb3ZlciBkcmVzZGVuIGR1YmFpIGR1YmxpbiBlZGdhciBlZHdhcmQgZWd5cHQg' +
  'ZWxzYSBlbW1hIGVyaWsgZXJuc3QgZXN0b25pYSBldXJvcGEgZXVyb3BlIGZpbmxhbmQgZmxvcmlkYSBmcmFuY2UgZnJl' +
  'eWEgZnJvZG8gZ2FuZGFsZiBnYW5nZXMgZ2F6YSBnZW5ldmEgZ2VvcmdlIGdlcm1hbiBnaGFuYSBnb25kb3IgZ3JheiBn' +
  'cmVlY2UgZ3JldGEgaGFkZXMgaGFtYnVyZyBoYW5uYSBoYW5vaSBoYXJhbGQgaGFybGVtIGhhcm9sZCBoYXJyeSBoYXZh' +
  'bmEgaGVjdG9yIGhlaWRpIGhlbGVuIGhlbGdhIGhlbnJ5IGhlcmEgaGVyY3VsZXMgaGVybWVzIGhpbmR1IGhvbGxhbmQg' +
  'aG9tZXIgaG9ydXMgaG91c3RvbiBodW5nYXJ5IGljZWxhbmQgaW5kaWEgaXJhbiBpcmFxIGlyZWxhbmQgaXNpcyBpc2xh' +
  'bSBpc3JhZWwgaXRhbGlhIGl0YWx5IGpha2FydGEgamFwYW4gamF2YSBqZXN1cyBqb2huIGpvcmRhbiBqdWRhcyBrYWJ1' +
  'bCBrYWxpIGthcmwga2VueWEga2lldiBraXJrIGtvcmVhIGtyaXNobmEga3V3YWl0IGxhb3MgbGVpcHppZyBsZW5pbiBs' +
  'ZW9uIGxpYnlhIGxpbWEgbGlueiBsaXNib24gbG9raSBsb25kb24gbHV0aGVyIGx1eG9yIGx5b24gbWFkcmlkIG1hbGF5' +
  'c2lhIG1hbGkgbWFsdGEgbWFuaWxhIG1hbyBtYXJpYSBtYXJrIG1hcnRpbiBtZWNjYSBtZWRpbmEgbWVsYm91cm5lIG1l' +
  'cmxpbiBtZXhpY28gbWlhbWkgbWlsYW4gbW9yZG9yIG1vc2NvdyBtb3NlcyBtdW5pY2ggbmFpcm9iaSBuZXBhbCBuZXB0' +
  'dW4gbmlnZXJpYSBub2FoIG5vcmEgbm9yd2F5IG9kaW4gb21hbiBvcmJhbiBvc2xvIG9zaXJpcyBvdHRvIG94Zm9yZCBw' +
  'YWtpc3RhbiBwYWxlcm1vIHBhbmFtYSBwYXJpcyBwZXJzaWEgcGVydSBwZXRlciBwaXNhIHBsYXRvIHBvbGFuZCBwb3J0' +
  'byBwb3J0dWdhbCBwcmFndWUgcHV0aW4gcWF0YXIgcXVlYmVjIHJhbGYgcmV5a2phdiByaG9kZXMgcmlnYSByb2JlcnQg' +
  'cm9sYW5kIHJvbWEgcm9tZSByb25hbGQgcm9zdG9jayBydWhyIHJ1c3NpYSBzYWhhcmEgc2FpZ29uIHNhbW9hIHNhbXNv' +
  'biBzYW50YSBzYXJhaCBzYXRhbiBzYXR1cm4gc2F1cm9uIHNjb3RsYW5kIHNlYXR0bGUgc2VvdWwgc2liZXJpYSBzaWRu' +
  'ZXkgc2llZ2ZyaWVkIHNpZW5hIHNpbW9uIHNvZmlhIHNvbWFsaWEgc3BhaW4gc3RhbGluIHN0ZXZlbiBzdWRhbiBzdmVu' +
  'IHN3ZWRlbiBzeWRuZXkgc3lyaWEgdGVocmFuIHRleGFzIHRob3IgdGhvbWFzIHRpYmV0IHRva3lvIHRvbGVkbyB0b3Jv' +
  'bnRvIHRyaWVyIHRyb2phIHRyb3kgdHJ1bXAgdHVuaXMgdHVyaW4gdHVya2V5IHR5cm9sIHVnYW5kYSB1a3JhaW5lIHVs' +
  'bSB1cHBzYWxhIHV0YWggdmFsaGFsbGEgdmFyYW5hc2kgdmF0aWNhbiB2ZW5pY2UgdmVudXMgdmVyZHVuIHZlcm9uYSB2' +
  'aWVubmEgdmlldG5hbSB2aXNobnUgd2FsZXMgd2FsdGVyIHdhcnNhdyB3aWxsaWFtIHdvdGFuIHllbWVuIHlvcmsgemFt' +
  'YmlhIHpldXMgenVyaWNoIGRhbm1hcmsgbm9yZ2Ugc3ZlcmlnZSBzdW9taSByb2xhbmQ=';

const list = (code: string): string[] => atob(code).split(' ');
const ugly = list(UGLY);
const real = list(REAL);

/** Whether a name may be given. */
export function nameWillDo(name: string): boolean {
  const n = name.toLowerCase();
  // Said aloud, a doubled letter is one.
  const plain = n.replace(/(.)\1+/g, '$1');
  return (
    !ugly.some((w) => n.includes(w) || plain.includes(w)) &&
    !real.some((w) => n === w || (w.length > 4 && n.startsWith(w)))
  );
}
