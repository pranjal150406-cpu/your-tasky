import { Component, createRef, type ReactNode, type RefObject } from 'react';
import { GLIDE, reducedMotion } from '../utils/motion';

const SLIDE_MS = 280;

interface Props {
  className: string;
  /** The box itself, for who draws it. */
  boxRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

/**
 * A box whose height slides when what's in it changes, instead of jumping, so what's under it moves along: the rows in a
 * task's window where parts open, change and close (asked by the user 2 Jan 2027).
 * (A class, because only there React says "I'm about to change the page": that's when the height before is measured.)
 */
export default class SmoothHeight extends Component<Props> {
  private own = createRef<HTMLDivElement>();
  private slide: Animation | null = null;

  private box() {
    return (this.props.boxRef ?? this.own).current!;
  }

  /** The height it has now (while it's still sliding: as far as it has come). */
  getSnapshotBeforeUpdate(): number {
    return this.box().offsetHeight;
  }

  componentDidUpdate(_props: Props, _state: unknown, from: number) {
    const box = this.box();
    this.slide?.cancel();
    this.slide = null;
    const to = box.offsetHeight;
    if (from === to || reducedMotion()) return;
    // (Cut off at the bottom meanwhile: what has no room yet would lie over the next row.)
    const at = (height: number) => ({ height: `${height}px`, overflowY: 'clip' });
    const slide = box.animate([at(from), at(to)], { duration: SLIDE_MS, easing: GLIDE });
    this.slide = slide;
    // It waits for the first picture after the tap: that takes a while on a slow phone, and the time would count as
    // part of the slide, so you'd only see the end of it.
    slide.pause();
    requestAnimationFrame(() => requestAnimationFrame(() => this.slide === slide && slide.play()));
  }

  render() {
    return (
      <div className={this.props.className} ref={this.props.boxRef ?? this.own}>
        {this.props.children}
      </div>
    );
  }
}
