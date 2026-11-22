import { Anchor, type AnchorProps } from "./Anchor";
import { cx } from "./cx";

/**
 * A link inside a sentence: the words as they are, underlined 3px below. `standalone`: a link on a line of its own
 * ("Open Google Sites"), which a finger gets 44px of without anything moving (the padding is taken back by the margin,
 * as TextButton's).
 */
export function TextLink({ className, standalone, ...rest }: AnchorProps & { standalone?: boolean }) {
  return <Anchor {...rest} className={cx("link", standalone && "link--standalone", className)} />;
}
