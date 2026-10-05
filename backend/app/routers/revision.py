"""/v1/revision — private mistake-to-mastery cards. Owner is always the authenticated user."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import Principal, get_user
from ..db import RevisionCard, get_session
from ..schemas import QuizQuestion, RevisionCardCreate, RevisionCardOut, RevisionCardUpdate, RevisionList

router = APIRouter(prefix="/v1/revision", tags=["revision"])


def _out(c: RevisionCard) -> RevisionCardOut:
    return RevisionCardOut(
        id=c.id,
        videoId=c.video_id,
        videoUrl=c.video_url,
        videoTitle=c.video_title,
        timestampMs=c.timestamp_ms,
        passage=c.passage,
        question=QuizQuestion.model_validate(c.question),
        chosenIndex=c.chosen_index,
        feedback=c.feedback,
        language=c.language,
        clientId=c.client_id,
        status=c.status,  # type: ignore[arg-type]
        attempts=c.attempts,
        createdAt=c.created_at.isoformat(),
        updatedAt=c.updated_at.isoformat(),
    )


def _owned(session: Session, user: Principal, card_id: str) -> RevisionCard:
    c = session.get(RevisionCard, card_id)
    if c is None or c.owner_id != user.id:
        raise HTTPException(404, {"code": "not_found", "message": "Card not found."})
    return c


@router.get("", response_model=RevisionList, response_model_by_alias=True)
def list_cards(user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> RevisionList:
    rows = session.execute(select(RevisionCard).where(RevisionCard.owner_id == user.id).order_by(RevisionCard.created_at.desc()).limit(500)).scalars().all()
    return RevisionList(cards=[_out(c) for c in rows])


@router.post("", response_model=RevisionCardOut, response_model_by_alias=True, status_code=201)
def create_card(body: RevisionCardCreate, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> RevisionCardOut:
    if body.client_id:
        existing = session.execute(select(RevisionCard).where(RevisionCard.owner_id == user.id, RevisionCard.client_id == body.client_id)).scalars().first()
        if existing:
            return _out(existing)  # idempotent re-send
    data = body.model_dump(by_alias=False)
    data["question"] = body.question.model_dump(by_alias=True)
    c = RevisionCard(owner_id=user.id, **data)
    session.add(c)
    try:
        session.commit()
    except IntegrityError as e:
        session.rollback()
        raise HTTPException(409, {"code": "duplicate", "message": "Card already exists."}) from e
    return _out(c)


@router.patch("/{card_id}", response_model=RevisionCardOut, response_model_by_alias=True)
def update_card(card_id: str, body: RevisionCardUpdate, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> RevisionCardOut:
    c = _owned(session, user, card_id)
    if body.status is not None:
        c.status = body.status
    if body.attempts is not None:
        c.attempts = body.attempts
    session.commit()
    return _out(c)


@router.delete("/{card_id}")
def delete_card(card_id: str, user: Principal = Depends(get_user), session: Session = Depends(get_session)) -> dict:
    c = _owned(session, user, card_id)
    session.delete(c)
    session.commit()
    return {"deleted": True}
