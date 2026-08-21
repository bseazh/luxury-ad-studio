PROJECT_SCHEMA_VERSION = 1


def migrate_project_payload(data: dict) -> dict:
    """Return a project payload upgraded to the current schema version."""
    if not isinstance(data, dict):
        return {}
    data = dict(data)
    data["schemaVersion"] = data.get("schemaVersion") or PROJECT_SCHEMA_VERSION
    return data
