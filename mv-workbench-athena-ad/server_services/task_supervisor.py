import threading


class TaskSupervisor:
    """Own background polling threads and prevent duplicate pollers per task."""

    def __init__(self):
        self._active = set()
        self._lock = threading.Lock()

    def start(self, task_id, target, *args, **kwargs):
        with self._lock:
            if task_id in self._active:
                return False
            self._active.add(task_id)

        def runner():
            try:
                target(*args, **kwargs)
            finally:
                with self._lock:
                    self._active.discard(task_id)

        threading.Thread(target=runner, daemon=True).start()
        return True

    def is_active(self, task_id):
        with self._lock:
            return task_id in self._active
