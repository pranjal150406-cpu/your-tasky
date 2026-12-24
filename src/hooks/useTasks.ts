import { useCallback, useEffect, useRef, useState } from 'react';
import { taskService } from '../services/tasks';
import type { Task, TaskInput } from '../types';

/** A change shown at once, before the server has it (the server's own copy replaces it when it answers). */
function changedHere(task: Task, changes: Partial<TaskInput>): Task {
  const next: Task = { ...task, ...changes };
  if (changes.status !== undefined) {
    next.completedAt = changes.status === 'done' ? (task.completedAt ?? new Date().toISOString()) : null;
  }
  return next;
}

export function useTasks(userId: string) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // The tasks as they are now (for putting one back when a change fails).
  const current = useRef(tasks);
  useEffect(() => {
    current.current = tasks;
  }, [tasks]);
  // Changes made here so far, and how many are still on their way to the server: a list loaded meanwhile may not
  // have them yet (it would undo them on the screen for a moment), so it isn't used.
  const changes = useRef(0);
  const sending = useRef(0);
  // Each task's newest change (its number): only the answer to that one is shown (one tick, then untick at once:
  // the first answer comes back after the second change and would undo it on the screen for a moment).
  const newest = useRef(new Map<string, number>());

  useEffect(() => {
    let active = true;
    const load = () => {
      const at = changes.current;
      return taskService.list(userId).then(
        (list) => {
          if (!active) return;
          if (changes.current === at && sending.current === 0) setTasks(list);
          setError('');
          setLoading(false);
        },
        (err: unknown) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Couldn’t load your tasks.');
          setLoading(false);
        },
      );
    };
    void load();
    // Coming back to the tab re-fetches, so changes made on another device show up.
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId]);

  const createTask = useCallback(
    async (input: TaskInput) => {
      changes.current++;
      sending.current++;
      try {
        const task = await taskService.create(userId, input);
        setTasks((prev) => [...prev, task]);
        return task;
      } finally {
        sending.current--;
      }
    },
    [userId],
  );

  // Shown at once (the tick on a card doesn't wait for the server, asked by the user 24 Dec 2026); if the server
  // refuses, the task goes back to how it was, and the error is thrown (the page shows it).
  const updateTask = useCallback(async (id: string, change: Partial<TaskInput>) => {
    const n = ++changes.current;
    newest.current.set(id, n);
    const before = current.current.find((t) => t.id === id);
    if (before) setTasks((prev) => prev.map((t) => (t.id === id ? changedHere(t, change) : t)));
    sending.current++;
    try {
      const task = await taskService.update(id, change);
      if (newest.current.get(id) === n) setTasks((prev) => prev.map((t) => (t.id === id ? task : t)));
    } catch (err) {
      if (newest.current.get(id) === n && before) setTasks((prev) => prev.map((t) => (t.id === id ? before : t)));
      throw err;
    } finally {
      sending.current--;
      if (newest.current.get(id) === n) newest.current.delete(id);
    }
  }, []);

  const deleteTask = useCallback(async (id: string) => {
    changes.current++;
    sending.current++;
    try {
      await taskService.remove(id);
      setTasks((prev) => prev.filter((t) => t.id !== id));
    } finally {
      sending.current--;
    }
  }, []);

  return { tasks, loading, error, setError, createTask, updateTask, deleteTask };
}
