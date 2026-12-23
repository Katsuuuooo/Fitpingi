import { describe, expect, it } from 'vitest';
import {
  createUndoRedoState,
  popRedo,
  popUndo,
  pushUndoRedoAction,
} from '@/domain/nutrition/undoRedoStack';

describe('undoRedoStack', () => {
  it('push, undo, redo rundreise', () => {
    let s = createUndoRedoState<{ kind: string; id: string }>();
    s = pushUndoRedoAction(s, { kind: 'duplicate', id: '1' });
    s = pushUndoRedoAction(s, { kind: 'delete', id: '2' });

    const u1 = popUndo(s);
    expect(u1.action).toEqual({ kind: 'delete', id: '2' });
    expect(u1.state.past).toHaveLength(1);
    expect(u1.state.future).toHaveLength(1);

    const r1 = popRedo(u1.state);
    expect(r1.action).toEqual({ kind: 'delete', id: '2' });
    expect(r1.state.past).toHaveLength(2);
    expect(r1.state.future).toHaveLength(0);
  });

  it('neue Aktion leert den Redo-Verlauf', () => {
    let s = createUndoRedoState<string>();
    s = pushUndoRedoAction(s, 'a');
    s = popUndo(s).state;
    s = pushUndoRedoAction(s, 'b');
    expect(s.future).toEqual([]);
    expect(s.past).toEqual(['b']);
  });

  it('leerer Stack liefert null', () => {
    const s = createUndoRedoState<string>();
    expect(popUndo(s).action).toBeNull();
    expect(popRedo(s).action).toBeNull();
  });

  it('begrenzt History auf maxSize', () => {
    let s = createUndoRedoState<number>();
    for (let i = 0; i < 5; i += 1) {
      s = pushUndoRedoAction(s, i, 3);
    }
    expect(s.past).toEqual([2, 3, 4]);
  });
});
