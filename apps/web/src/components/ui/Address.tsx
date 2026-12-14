import { Fragment, type ReactNode } from "react";

/**
 * An e-mail address, a web address or a package name (with any punctuation stuck to it), whole on one line wherever it
 * fits, as plain words are: a box of its own as wide as the address (globals.css ".address"), so a line breaks around
 * it, never inside, while it fits. Only an address wider than its whole line (200% text on a narrow phone) breaks inside,
 * where such an address may (the style books' rule): an e-mail after its "@" ("hello@" / "typeplay.app"), its domain a
 * box of its own too, so it breaks before a dot only when it alone is wider than the line; a web address or a package
 * name after a single "/" or a "_", and before a dot that starts a word ("play.google" / ".com/apps/"). An address longer
 * than LONG letters never fits a phone's line whole, so it is no box: it flows with the words around it, breaking at the
 * same places (a box as wide as the line would push the words after it to a line of their own).
 */
const LONG = 40;
export function Address({ value }: { value: string }) {
  const at = value.indexOf("@");
  if (at > 0 && at < value.length - 1)
    return (
      <span className="address">
        {/* A long name before the "@" breaks before a dot that starts a word, too ("a.very.long" / ".name@"). */}
        {value
          .slice(0, at + 1)
          .split(/(?=\.[A-Za-z])/)
          .map((piece, i) => (
            <Fragment key={i}>
              {i > 0 && <wbr />}
              {piece}
            </Fragment>
          ))}
        <wbr />
        <Address value={value.slice(at + 1)} />
      </span>
    );
  const pieces = value.split(/(?<=_)|(?<=\/)(?!\/)|(?=\.[A-Za-z])/);
  return (
    <span className={value.length > LONG ? "address address--flow" : "address"}>
      {pieces.map((piece, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {i === pieces.length - 1 ? <WithEnd piece={piece} /> : piece}
        </Fragment>
      ))}
    </span>
  );
}

/** The last piece with the punctuation stuck to the address ("…f2)," or "….com.") kept on its last letter's line: a
 * piece wider than its line breaks inside, and the punctuation alone on the next line read as a fault. */
function WithEnd({ piece }: { piece: string }) {
  const end = /^(.*?)(\w[)\]}>,.;:!?'"’”]+)$/.exec(piece);
  if (!end) return piece;
  return (
    <>
      {end[1]}
      <span className="address__end">{end[2]}</span>
    </>
  );
}

const ADDRESS = /[\w-]\.[A-Za-z]{2,}|\w@\w/;
/** A long machine word with punctuation after it (an API's "(team C7MF2MVKKQ)."): wider than a narrow phone's line at
 * 200% text, it breaks inside, so its last letter keeps the punctuation (WithEnd), never ")." alone (2026-12-14). */
const LONG_END = /^\S*\w{8,}[)\]}>,.;:!?'"’”]+$/;

/** Words with the addresses in them as Address (see above), and long words' ending punctuation kept on their last letter,
 * for text kept as one string (the legal pages, an API's check sentences). */
export function withAddresses(text: string): ReactNode {
  if (!ADDRESS.test(text) && !text.split(/\s+/).some((w) => LONG_END.test(w) || SNAKE.test(w))) return text;
  return text.split(/(\s+)/).map((word, i) =>
    ADDRESS.test(word) ? <Address key={i} value={word} /> : SNAKE.test(word) ? <Snake key={i} word={word} /> : LONG_END.test(word) ? <WithEnd key={i} piece={word} /> : word,
  );
}

/** A machine name with underscores (Xcode's "SWIFT_VERSION", an API's error code): it may break after an "_", as an
 * address does, so a line too narrow for it whole breaks it there and never inside a part (2026-12-14). */
const SNAKE = /^\S*[A-Za-z0-9]_[A-Za-z0-9]\S*$/;
function Snake({ word }: { word: string }) {
  const parts = word.split(/(?<=_)/);
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {i === parts.length - 1 && LONG_END.test(part) ? <WithEnd piece={part} /> : part}
    </Fragment>
  ));
}
