"""Sécurité : mots de passe (bcrypt), authentification JWT, rôles, journalisation des accès."""
import os
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from bson import ObjectId
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from db import db

JWT_SECRET = os.getenv("JWT_SECRET", "changez-ce-secret-en-production-0123456789")
JWT_ALGO = "HS256"
JWT_DUREE_H = 8

bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(10)).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


def create_token(user: dict) -> str:
    payload = {
        "sub": str(user["_id"]),
        "role": user["role"],
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_DUREE_H),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "inconnue"


def log_access(email: str, action: str, succes: bool, request: Request, user_id=None):
    """Journalisation dans la collection access_logs (purgée automatiquement après 180 jours)."""
    db.access_logs.insert_one({
        "user_id": user_id, "email": email, "action": action, "succes": succes,
        "ip": client_ip(request), "date": datetime.utcnow(),
    })


def get_current_user(request: Request, cred: HTTPAuthorizationCredentials = Depends(bearer)):
    if cred is None:
        raise HTTPException(401, "Authentification requise")
    try:
        payload = jwt.decode(cred.credentials, JWT_SECRET, algorithms=[JWT_ALGO])
        user = db.users.find_one({"_id": ObjectId(payload["sub"])})
    except Exception:                                   # noqa: BLE001  (jeton invalide / expiré)
        raise HTTPException(401, "Jeton invalide ou expiré")
    if not user or not user.get("actif", True):
        raise HTTPException(401, "Compte inconnu ou désactivé")
    return user


def require_roles(*roles):
    """Dépendance FastAPI : autorise uniquement certains rôles et journalise les refus."""
    def dep(request: Request, user=Depends(get_current_user)):
        if user["role"] not in roles:
            log_access(user["email"], "acces_refuse", False, request, user["_id"])
            raise HTTPException(403, "Droits insuffisants pour cette action")
        return user
    return dep
