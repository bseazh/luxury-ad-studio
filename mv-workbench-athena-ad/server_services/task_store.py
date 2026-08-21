import json
from pathlib import Path


class TaskStore:
    """Persist video job state in the active project's jobs.json."""

    def __init__(self, get_project_dir):
        self._get_project_dir = get_project_dir
        self.tasks = {}
        self.reload()

    def path(self, project_dir: Path = None):
        return (project_dir or self._get_project_dir()) / "jobs.json"

    def load(self, project_dir: Path = None):
        path = self.path(project_dir)
        if not path.exists():
            return {}
        try:
            data = json.loads(path.read_text())
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def reload(self, project_dir: Path = None):
        self.tasks = self.load(project_dir)
        return self.tasks

    def save(self, project_dir: Path = None):
        try:
            path = self.path(project_dir)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(self.tasks, ensure_ascii=False, indent=2))
        except Exception as e:
            print(f"[tasks] persist failed: {e}", flush=True)

    def set(self, task_id: str, **updates):
        info = self.tasks.setdefault(task_id, {})
        info.update(updates)
        self.save()
        return info

    def all(self):
        return self.tasks
