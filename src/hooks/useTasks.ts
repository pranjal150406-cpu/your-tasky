import { useCallback, useEffect, useState } from 'react';
import { taskService } from '../services/tasks';
import type { Task, TaskInput } from '../types';

export function useTasks(userId: string) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = () =>
      taskService.list(userId).then(
        (list) => {
          if (!active) return;
          setTasks(list);
          setError('');
          setLoading(false);
        },
        (err: unknown) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Couldn’t load your tasks.');
          setLoading(false);
        },
      );
    load();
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
      const task = await taskService.create(userId, input);
      setTasks((prev) => [...prev, task]);
      return task;
    },
    [userId],
  );

  const updateTask = useCallback(async (id: string, changes: Partial<TaskInput>) => {
    const task = await taskService.update(id, changes);
    setTasks((prev) => prev.map((t) => (t.id === id ? task : t)));
  }, []);

  const deleteTask = useCallback(async (id: string) => {
    await taskService.remove(id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return { tasks, loading, error, setError, createTask, updateTask, deleteTask };
}
