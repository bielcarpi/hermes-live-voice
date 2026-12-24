// Turns the Markdown that Hermes writes into sentences that can be read aloud,
// while Hermes is still writing.

const MAX_SENTENCE_CHARS = 240;
const MAX_LINE_CHARS = 20_000;
const SENTENCE_END = /[.!?…]+["'”’»)\]]*(?=\s)|[。！？]+["'”’»）」』]*/gu;
const SOFT_BREAK = /[,;:，；：、](?=\s|$)|\s[–—-](?=\s)/gu;
const ABBREVIATION =
  /(?:^|[\s(])(?:\p{L}|\d{1,2}|e\.g|i\.e|p\.\s?ej|p\.\s?ex|mr|mrs|ms|dr|dra|sr|sra|st|vs|etc|approx|aprox|no|núm|fig|vol|ee\.\s?uu)\.$/iu;

export class SpokenText {
  private line = "";
  /** The marks that opened the code block being skipped. */
  private fence = "";

  /** Adds text as it arrives and returns the sentences that are complete. */
  push(text: string): string[] {
    this.line += text.replace(/\r\n?/gu, "\n");
    const spoken: string[] = [];
    for (let end = this.line.indexOf("\n"); end >= 0; end = this.line.indexOf("\n")) {
      spoken.push(...this.finishLine(this.line.slice(0, end)));
      this.line = this.line.slice(end + 1);
    }
    if (this.line.length > MAX_LINE_CHARS) {
      spoken.push(...this.finishLine(this.line));
      this.line = "";
    }
    if (!this.fence && !/^\s*(?:```|~~~|`{1,2}$|~{1,2}$|\|)/u.test(this.line)) {
      const ready = completeSentences(this.line);
      if (ready > 0) {
        spoken.push(...split(speakable(this.line.slice(0, ready))));
        this.line = this.line.slice(ready).trimStart();
      }
    }
    return spoken;
  }

  /** Returns what is left once the answer is complete. */
  end(): string[] {
    const spoken = this.finishLine(this.line);
    this.line = "";
    this.fence = "";
    return spoken;
  }

  private finishLine(line: string): string[] {
    // "```npm test```" on one line is a short command and not the start of a block.
    const fence = /^\s*(`{3,}(?!.*`)|~{3,})/u.exec(line)?.[1];
    if (fence) {
      if (!this.fence) this.fence = fence;
      else if (fence.startsWith(this.fence) && line.trim() === fence) this.fence = "";
      return [];
    }
    // Code, tables and rules make no sense out loud.
    if (this.fence || /^\s*\|/u.test(line) || /^\s*(?:[-*_]\s*){3,}$/u.test(line)) return [];
    return split(speakable(line));
  }
}

/** How much of an unfinished line can be read now, without cutting a sentence, a link or bold text. */
function completeSentences(line: string): number {
  let ready = 0;
  for (const match of line.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length;
    const sentence = line.slice(0, end);
    if (ABBREVIATION.test(sentence) || hasOpenMarkup(sentence)) continue;
    ready = end;
  }
  return ready;
}

function hasOpenMarkup(text: string): boolean {
  return (text.match(/`/gu)?.length ?? 0) % 2 === 1
    || (text.match(/\*\*/gu)?.length ?? 0) % 2 === 1
    || text.lastIndexOf("[") > text.lastIndexOf("]")
    || /\]\([^)]*$/u.test(text);
}

export function speakable(markdown: string): string {
  return markdown
    .replace(/^\s*(?:#{1,6}|>+|[-*+]|\d{1,3}[.)])\s+/u, "")
    .replace(/^\[[ x]\]\s+/iu, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
    .replace(/<?\bhttps?:\/\/[^\s<>)]+>?/giu, "")
    .replace(/<\/?[a-z][^>]*>/giu, " ")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/gu, "$2")
    .replace(/(^|[\s(])[*_](?=\S)([^*_]+)(?<=\S)[*_](?=$|[\s).,;:!?])/gu, "$1$2")
    .replace(/`+/gu, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, " ")
    .replace(/\(\s*\)/gu, "")
    .replace(/\s+([,.;:!?])/gu, "$1")
    .replace(/\s+/gu, " ")
    .trim();
}

function split(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (const match of `${text} `.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length;
    const sentence = text.slice(start, end);
    if (ABBREVIATION.test(sentence)) continue;
    sentences.push(sentence);
    start = end;
  }
  sentences.push(text.slice(start));
  return sentences
    .flatMap((sentence) => shorten(sentence.trim()))
    .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));
}

/** Breaks a very long sentence at its commas, or between words, so that it can start sooner. */
function shorten(sentence: string): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > MAX_SENTENCE_CHARS) {
    const head = rest.slice(0, MAX_SENTENCE_CHARS);
    const soft = [...head.matchAll(SOFT_BREAK)].at(-1);
    const softEnd = soft ? soft.index + soft[0].length : 0;
    const end = softEnd > MAX_SENTENCE_CHARS / 3
      ? softEnd
      : Math.max(head.lastIndexOf(" "), 0) || MAX_SENTENCE_CHARS;
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
