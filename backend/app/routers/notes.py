"""/v1/notes — owner is always the authenticated user; client-supplied owner ids do not exist."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import Principal, get_user
from ..db import Note, Profile, QuizAttempt, RevisionCard, UsageEvent, get_session
from ..schemas import (
    NoteCreate,
    NoteOut,
    NotesExport,
    NotesList,
    NotesMigrateRequest,
    NotesMigrateResponse,
    NoteUpdate,
    QuizAttemptCreate,
    QuizAttemptOut,
)

router = APIRouter(prefix="/v1", tags=["notes"])


def _ensure_profile(session: Session, user: Principal) -> None:
    if session.get(Profile, user.id) is None:
        session.add(Profile(id=user.id, email=user.email))
        try:
            session.commit()
        except IntegrityError:
            session.rollback()


def _out(n: Note) -> NoteOut:
    return NoteOut(
        id=n.id,
        videoId=n.video_id,
        videoUrl=n.video_url,
        videoTitle=n.video_title,
        timestampMs=n.timestamp_ms,
        originalText=n.original_text,
        translatedText=n.translated_text,
        explanation=n.explanation,
        language=n.language,
        clientId=n.client_id,
        createdAt=n.created_at.isoformat(),
        updatedAt=n.updated_at.isoformat(),
    )


def _owned(session: Session, user: Principal, note_id: str) -> Note:
    n = session.get(Note, note_id)
    # Same 404 whether the note is missing or belongs to someone else: no existence leak.
    if n is None or n.owner_id != user.id:
        raise HTTPException(404, {"code": "not_found", "message": "Note not found."})
    return n


@router.get("/notes", response_model=NotesList, response_model_by_alias=True)
def list_notes(q: str | None = Query(default=None, max_length=200), user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> NotesList:
    stmt = select(Note).where(Note.owner_id == user.id).order_by(Note.created_at.desc()).limit(500)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(Note.original_text.ilike(like), Note.translated_text.ilike(like), Note.explanation.ilike(like), Note.video_title.ilike(like)))
    return NotesList(notes=[_out(n) for n in session.execute(stmt).scalars().all()])


@router.post("/notes", response_model=NoteOut, response_model_by_alias=True, status_code=201)
def create_note(body: NoteCreate, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> NoteOut:
    _ensure_profile(session, user)
    n = Note(owner_id=user.id, **body.model_dump(by_alias=False))
    session.add(n)
    try:
        session.commit()
    except IntegrityError as e:
        session.rollback()
        raise HTTPException(409, {"code": "duplicate", "message": "A note with this client id already exists."}) from e
    return _out(n)


@router.patch("/notes/{note_id}", response_model=NoteOut, response_model_by_alias=True)
def update_note(note_id: str, body: NoteUpdate, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> NoteOut:
    n = _owned(session, user, note_id)
    for k, v in body.model_dump(by_alias=False, exclude_unset=True).items():
        setattr(n, k, v)
    session.commit()
    return _out(n)


@router.delete("/notes/{note_id}")
def delete_note(note_id: str, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> dict:
    n = _owned(session, user, note_id)
    session.delete(n)
    session.commit()
    return {"deleted": True}


@router.post("/notes/migrate", response_model=NotesMigrateResponse, response_model_by_alias=True)
def migrate_notes(body: NotesMigrateRequest, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> NotesMigrateResponse:
    """Idempotent: (owner, client_id) is unique, so re-sending the same batch creates nothing new."""
    _ensure_profile(session, user)
    created = skipped = 0
    mapping: dict[str, str] = {}
    for item in body.notes:
        existing = session.execute(select(Note).where(Note.owner_id == user.id, Note.client_id == item.client_id)).scalars().first()
        if existing:
            skipped += 1
            mapping[item.client_id] = existing.id
            continue
        n = Note(owner_id=user.id, **item.model_dump(by_alias=False))
        session.add(n)
        try:
            session.commit()
            created += 1
            mapping[item.client_id] = n.id
        except IntegrityError:
            session.rollback()
            dup = session.execute(select(Note).where(Note.owner_id == user.id, Note.client_id == item.client_id)).scalars().first()
            skipped += 1
            if dup:
                mapping[item.client_id] = dup.id
    return NotesMigrateResponse(created=created, skipped=skipped, mapping=mapping)


@router.get("/notes/export", response_model=NotesExport)
def export_notes(format: str = Query(default="markdown", pattern="^(markdown|json)$"), user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> NotesExport:
    notes = session.execute(select(Note).where(Note.owner_id == user.id).order_by(Note.created_at.desc())).scalars().all()
    if format == "json":
        return NotesExport(format="json", content=json.dumps([_out(n).model_dump(by_alias=True) for n in notes], ensure_ascii=False, indent=2))
    lines = ["# Tutorly notes", ""]
    for n in notes:
        ts = f" @ {n.timestamp_ms // 1000}s" if n.timestamp_ms is not None else ""
        lines.append(f"## {n.video_title or n.video_id or 'Note'}{ts}")
        if n.video_url:
            lines.append(f"Source: {n.video_url}")
        lines += [f"Language: {n.language} · Created: {n.created_at.isoformat()}", "", "> " + n.original_text.replace("\n", "\n> ")]
        if n.translated_text:
            lines += ["", f"**Translation:** {n.translated_text}"]
        if n.explanation:
            lines += ["", f"**Explanation (AI-generated):** {n.explanation}"]
        lines.append("")
    return NotesExport(format="markdown", content="\n".join(lines))


# ---------- quiz attempts ----------


@router.post("/quiz/attempts", status_code=201)
def create_attempt(body: QuizAttemptCreate, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> dict:
    _ensure_profile(session, user)
    if body.score > body.total or len(body.answers) != len(body.questions):
        raise HTTPException(400, {"code": "invalid_attempt", "message": "Score/answers do not match the questions."})
    # Recompute the score server-side; never trust the client's number.
    score = sum(1 for a, q in zip(body.answers, body.questions, strict=True) if a == q.correct_index)
    att = QuizAttempt(owner_id=user.id, video_id=body.video_id, language=body.language, score=score, total=len(body.questions), answers=body.answers, questions=[q.model_dump(by_alias=True) for q in body.questions])
    session.add(att)
    session.commit()
    return {"id": att.id}


@router.get("/quiz/attempts")
def list_attempts(user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> dict:
    rows = session.execute(select(QuizAttempt).where(QuizAttempt.owner_id == user.id).order_by(QuizAttempt.created_at.desc()).limit(100)).scalars().all()
    return {"attempts": [QuizAttemptOut(id=a.id, videoId=a.video_id, language=a.language, score=a.score, total=a.total, createdAt=a.created_at.isoformat()).model_dump(by_alias=True) for a in rows]}


# ---------- account deletion ----------


@router.delete("/account")
def delete_account_data(user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> dict:
    """Delete everything this backend stores for the user. The Supabase auth user itself is
    deleted via the Supabase dashboard/Admin API (documented in docs/PRIVACY.md)."""
    for model in (Note, QuizAttempt, RevisionCard):
        for row in session.execute(select(model).where(model.owner_id == user.id)).scalars().all():
            session.delete(row)
    for row in session.execute(select(UsageEvent).where(UsageEvent.subject == user.subject)).scalars().all():
        session.delete(row)
    prof = session.get(Profile, user.id)
    if prof:
        session.delete(prof)
    session.commit()
    return {"deleted": True}
