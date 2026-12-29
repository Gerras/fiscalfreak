"""Read and save unfinished setup in the caller's SQLite transaction."""
from fastapi import HTTPException
from sqlalchemy import insert, select, update

import finance_db
from database.models import Draft, Household
from .schemas import DraftUpdate, OnboardingDraft, OnboardingState


def read_onboarding(connection):
    state = connection.scalar(select(Household.state))
    if state == "draft":
        row = connection.execute(select(Draft)).one_or_none()
        if row is None:
            raise ValueError("Missing onboarding draft")
        return OnboardingState(state=state, page=row.page, revision=row.revision,
                               draft=OnboardingDraft.model_validate_json(row.payload))
    if state is None:
        db = connection.connection.driver_connection
        state = "pristine" if finance_db.is_pristine(db) else "established"
    return OnboardingState(state=state, page="household", revision=0, draft=None)


def save_draft(connection, submission: DraftUpdate):
    """Compare revisions after BEGIN IMMEDIATE, before inserting or updating any records."""
    current = read_onboarding(connection)
    if current.state not in ("pristine", "draft"):
        raise HTTPException(409, "This household already has data")
    if submission.revision != current.revision:
        raise HTTPException(409, "This draft was updated in another tab")

    revision = current.revision + 1
    values = dict(revision=revision, page=submission.page, payload=submission.draft.model_dump_json())
    if current.state == "pristine":
        connection.execute(insert(Household).values(id=1, state="draft"))
        connection.execute(insert(Draft).values(id=1, **values))
    else:
        connection.execute(update(Draft).where(Draft.id == 1).values(**values))
    return OnboardingState(state="draft", revision=revision, page=submission.page, draft=submission.draft)
