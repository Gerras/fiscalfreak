"""Run revisions inside the application's existing SQLite transaction."""
from alembic import context

from database.models import Base


connection = context.config.attributes.get("connection")
if connection is None or not connection.in_transaction():
    raise RuntimeError("Use finance_db.py upgrade to migrate a household database.")

context.configure(
    connection=connection,
    target_metadata=Base.metadata,
    transactional_ddl=True,
    render_as_batch=True,
)
with context.begin_transaction():
    context.run_migrations()
