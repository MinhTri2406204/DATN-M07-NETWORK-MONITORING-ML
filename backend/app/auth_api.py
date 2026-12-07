from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models, schemas
from app.auth import create_access_token, hash_password, require_admin, require_user, verify_password
from app.database import get_db


router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])


@router.get("/status", response_model=schemas.AuthStatus)
def auth_status(db: Session = Depends(get_db)) -> schemas.AuthStatus:
    return schemas.AuthStatus(setup_required=(db.scalar(select(func.count(models.User.id))) or 0) == 0)


@router.post("/bootstrap", response_model=schemas.TokenResponse, status_code=status.HTTP_201_CREATED)
def bootstrap_admin(payload: schemas.BootstrapRequest, db: Session = Depends(get_db)) -> schemas.TokenResponse:
    if (db.scalar(select(func.count(models.User.id))) or 0) > 0:
        raise HTTPException(status_code=409, detail="Hệ thống đã có tài khoản quản trị")
    user = models.User(
        username=payload.username.strip(),
        password_hash=hash_password(payload.password),
        role="admin",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token, expires_at = create_access_token(user)
    return schemas.TokenResponse(access_token=token, expires_at=expires_at, user=user)


@router.post("/login", response_model=schemas.TokenResponse)
def login(payload: schemas.LoginRequest, db: Session = Depends(get_db)) -> schemas.TokenResponse:
    user = db.scalar(select(models.User).where(models.User.username == payload.username.strip()))
    if user is None or not user.is_active or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Tên đăng nhập hoặc mật khẩu không đúng")
    token, expires_at = create_access_token(user)
    return schemas.TokenResponse(access_token=token, expires_at=expires_at, user=user)


@router.get("/me", response_model=schemas.UserRead)
def current_user(user: models.User = Depends(require_user)) -> models.User:
    return user


@router.get("/users", response_model=list[schemas.UserRead])
def list_users(
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[models.User]:
    return list(db.scalars(select(models.User).order_by(models.User.username)))


@router.post("/users", response_model=schemas.UserRead, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: schemas.UserCreate,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> models.User:
    user = models.User(
        username=payload.username.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=payload.is_active,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Tên đăng nhập đã tồn tại") from exc
    db.refresh(user)
    return user


@router.put("/users/{user_id}", response_model=schemas.UserRead)
def update_user(
    user_id: int,
    payload: schemas.UserUpdate,
    admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> models.User:
    user = db.get(models.User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản")
    changes = payload.model_dump(exclude_unset=True)
    password = changes.pop("password", None)
    if password:
        user.password_hash = hash_password(password)
    for field, value in changes.items():
        setattr(user, field, value)
    if user.id == admin.id and (not user.is_active or user.role != "admin"):
        raise HTTPException(status_code=400, detail="Không thể tự khóa hoặc hạ quyền tài khoản đang dùng")
    db.commit()
    db.refresh(user)
    return user


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: int,
    admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Không thể xóa tài khoản đang đăng nhập")
    user = db.get(models.User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản")
    db.delete(user)
    db.commit()
