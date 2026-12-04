import { useCallback, useEffect, useState } from 'react';
import { taskService } from '../services/tasks';
import type { Task, TaskInput } from '../types';

export function useTasks(userId: string) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    taskService.list(userId).then((list) => {
      if (!active) return;
      setTasks(list);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const createTask = useCallback(
    async (input: TaskInput) => {
      const task = await taskService.create(userId, input);
      setTasks((prev) => [...prev, task]);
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

  return { tasks, loading, createTask, updateTask, deleteTask };
}
