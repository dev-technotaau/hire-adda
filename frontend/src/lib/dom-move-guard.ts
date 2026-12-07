/**
 * Pages something else rewrote under React
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Chrome's page translation, and some browser add-ons, replace text React
 * rendered with their own elements (translation wraps it in <font> tags). When
 * React later updates that part of the page, it asks a parent to remove a node,
 * or to insert one before a node, that is no longer the parent's child, and the
 * browser throws "NotFoundError: Failed to execute 'removeChild' on 'Node'".
 * React treats that as a crash, so the visitor gets the error screen in place of
 * the page (Sentry HIRE-ADDA-WEB-16, 7 Dec 2026: typing in the job search on a
 * phone).
 *
 * guardDomMoves wraps Node.prototype.removeChild and insertBefore so a node that
 * something else moved is handled where it is now:
 *  - removeChild: a node still inside the parent (for example wrapped in <font>)
 *    is removed from where it sits; one already gone is left alone.
 *  - insertBefore: the new node goes before the parent's child that now holds
 *    the reference node, or at the end when the reference is gone.
 * A call whose nodes are where the browser expects them goes straight to the
 * browser's own method, so pages nobody rewrote behave exactly as before. This is
 * the workaround React's maintainers suggest (facebook/react#11538), keeping the
 * nodes rather than dropping them.
 */

export type DomMove = 'removeChild' | 'insertBefore';

/** Marks the prototype once wrapped, so a second call (or hot reload) is a no-op */
const GUARDED = Symbol.for('hireadda.dom-move-guard');

type RemoveChild = (this: Node, child: Node) => Node;
type InsertBefore = (this: Node, node: Node, child: Node | null) => Node;

/** onMove hears of each call that found a moved node; it may not throw (it is caught). */
export function guardDomMoves(onMove: (method: DomMove) => void): void {
  if (typeof Node !== 'function' || !Node.prototype) return;
  const proto = Node.prototype;
  const marks = proto as unknown as Record<symbol, boolean | undefined>;
  if (marks[GUARDED]) return;

  const removeChild = proto.removeChild as RemoveChild;
  const insertBefore = proto.insertBefore as InsertBefore;
  const tell = (method: DomMove) => {
    try {
      onMove(method);
    } catch {
      // reporting never gets in the page's way
    }
  };

  proto.removeChild = function guardedRemoveChild<T extends Node>(this: Node, child: T): T {
    // Not a node at all: the browser's own error, as before
    if (!(child instanceof Node) || child.parentNode === this) {
      return removeChild.call(this, child) as T;
    }
    tell('removeChild');
    const holder = child.parentNode;
    if (holder && this.contains(child)) removeChild.call(holder, child);
    return child;
  };

  proto.insertBefore = function guardedInsertBefore<T extends Node>(
    this: Node,
    node: T,
    child: Node | null,
  ): T {
    if (!(child instanceof Node) || child.parentNode === this) {
      return insertBefore.call(this, node, child) as T;
    }
    tell('insertBefore');
    let anchor: Node | null = child;
    while (anchor && anchor.parentNode !== this) anchor = anchor.parentNode;
    // anchor is null when the reference left this parent altogether: append
    return insertBefore.call(this, node, anchor) as T;
  };

  marks[GUARDED] = true;
}
