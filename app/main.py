"""API FastAPI - Réclamations citoyennes (MongoDB + Neo4j + IA).
Lancer :  uvicorn main:app --reload      puis ouvrir  http://localhost:8000
Documentation interactive (Swagger) :  http://localhost:8000/docs
"""
import os
import re
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Literal, Optional

from bson import ObjectId
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from ai import engine
from db import db, graph_run, sync_claim_to_graph, sync_status_to_graph
from security import (create_token, get_current_user, hash_password, log_access,
                      require_roles, verify_password)

Statut = Literal["nouvelle", "en_cours", "resolue", "rejetee"]
BASE_DIR = os.path.dirname(os.path.abspath(__file__))


@asynccontextmanager
async def lifespan(app: FastAPI):
    n = engine.train(db.claims)
    print(f"[IA] modèle entraîné sur {n} exemples")
    yield


app = FastAPI(title="SignalCité", version="1.0", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")


# --------------------------------------------------------------------- utilitaires
def ser(o):
    """Convertit ObjectId / datetime en types JSON et retire les champs sensibles."""
    if isinstance(o, ObjectId):
        return str(o)
    if isinstance(o, datetime):
        return o.isoformat() + "Z"
    if isinstance(o, dict):
        return {k: ser(v) for k, v in o.items() if k != "mot_de_passe"}
    if isinstance(o, list):
        return [ser(x) for x in o]
    return o


def oid(value: str) -> ObjectId:
    try:
        return ObjectId(value)
    except Exception:                                   # noqa: BLE001
        raise HTTPException(400, "Identifiant invalide")


def service_codes(user) -> list:
    """Catégories rattachées au service d'un agent."""
    return [c["code"] for c in db.categories.find({"service": user.get("service")}, {"code": 1})]


def load_claim(ref: str, user) -> dict:
    """Charge une réclamation en appliquant les droits d'accès selon le rôle."""
    claim = db.claims.find_one({"reference": ref})
    if not claim:
        raise HTTPException(404, "Réclamation introuvable")
    if user["role"] == "citoyen" and claim["citoyen_id"] != user["_id"]:
        raise HTTPException(403, "Cette réclamation ne vous appartient pas")
    if user["role"] == "agent" and claim["categorie"] not in service_codes(user):
        raise HTTPException(403, "Cette réclamation relève d'un autre service")
    return claim


def next_reference() -> str:
    year = datetime.utcnow().year
    last = db.claims.find_one({"reference": {"$regex": f"^REC-{year}-"}}, sort=[("reference", -1)])
    n = int(last["reference"].split("-")[-1]) + 1 if last else 1
    return f"REC-{year}-{n:04d}"


# --------------------------------------------------------------------- modèles d'entrée
# Les champs typés (str, float...) empêchent l'injection d'opérateurs NoSQL ({"$ne": ...}).
class RegisterIn(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=120)
    password: str = Field(min_length=8, max_length=72)
    quartier: Optional[str] = Field(default=None, max_length=60)


class LoginIn(BaseModel):
    email: str = Field(max_length=120)
    password: str = Field(max_length=72)


class ClaimIn(BaseModel):
    titre: str = Field(min_length=5, max_length=120)
    description: str = Field(min_length=10, max_length=2000)
    quartier: str = Field(min_length=2, max_length=60)
    lng: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    categorie: Optional[str] = Field(default=None, max_length=30)


class AnalyzeIn(BaseModel):
    titre: str = Field(min_length=3, max_length=120)
    description: str = Field(default="", max_length=2000)


class StatusIn(BaseModel):
    statut: Statut
    note: str = Field(default="", max_length=300)


class CommentIn(BaseModel):
    texte: str = Field(min_length=2, max_length=500)


class RatingIn(BaseModel):
    note: int = Field(ge=1, le=5)
    commentaire: str = Field(default="", max_length=300)


# --------------------------------------------------------------------- authentification
@app.post("/api/auth/register", status_code=201, tags=["Authentification"])
def register(data: RegisterIn):
    """Inscription : crée toujours un compte *citoyen* (les agents/admin sont créés par l'administrateur)."""
    doc = {"nom": data.nom, "email": data.email.lower(), "mot_de_passe": hash_password(data.password),
           "role": "citoyen", "service": None, "quartier": data.quartier, "actif": True,
           "date_inscription": datetime.utcnow()}
    try:
        db.users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "Cet e-mail est déjà utilisé")
    return {"message": "Compte créé"}


@app.post("/api/auth/login", tags=["Authentification"])
def login(data: LoginIn, request: Request):
    email = data.email.lower()
    # protection force brute : 5 échecs en 10 minutes -> compte temporairement bloqué
    since = datetime.utcnow() - timedelta(minutes=10)
    echecs = db.access_logs.count_documents(
        {"email": email, "action": "login", "succes": False, "date": {"$gte": since}})
    if echecs >= 5:
        raise HTTPException(429, "Trop de tentatives échouées. Réessayez dans 10 minutes.")

    user = db.users.find_one({"email": email})
    if not user or not user.get("actif", True) or not verify_password(data.password, user["mot_de_passe"]):
        log_access(email, "login", False, request, user["_id"] if user else None)
        raise HTTPException(401, "E-mail ou mot de passe incorrect")
    log_access(email, "login", True, request, user["_id"])
    return {"access_token": create_token(user), "token_type": "bearer",
            "role": user["role"], "nom": user["nom"], "service": user.get("service")}


@app.get("/api/me", tags=["Authentification"])
def me(user=Depends(get_current_user)):
    return ser(user)


# --------------------------------------------------------------------- références
@app.get("/api/categories", tags=["Référentiels"])
def categories(user=Depends(get_current_user)):
    return ser(list(db.categories.find({}, {"_id": 0})))


# --------------------------------------------------------------------- IA
@app.post("/api/ai/analyze", tags=["IA"])
def ai_analyze(data: AnalyzeIn, user=Depends(get_current_user)):
    """Aperçu IA sans enregistrer : catégorie, urgence et mots-clés détectés."""
    return engine.analyze_text(data.titre, data.description or data.titre)


@app.post("/api/ai/retrain", tags=["IA"])
def ai_retrain(user=Depends(require_roles("admin"))):
    return {"exemples": engine.train(db.claims)}


# --------------------------------------------------------------------- réclamations
@app.post("/api/claims", status_code=201, tags=["Réclamations"])
def create_claim(data: ClaimIn, request: Request, user=Depends(require_roles("citoyen"))):
    """Dépôt d'une réclamation. L'IA classe, estime l'urgence et détecte un éventuel doublon."""
    texte = data.titre + " " + data.description
    analyse = engine.analyze_text(data.titre, data.description)

    categorie = data.categorie or analyse["categorie_predite"]
    if not db.categories.find_one({"code": categorie}):
        raise HTTPException(400, "Catégorie inconnue")
    urgence, _, _ = engine.estimate_urgency(texte, categorie)

    doublon = engine.find_duplicate(db.claims, categorie, data.lng, data.lat, texte)
    now = datetime.utcnow()
    ref = next_reference()
    claim = {
        "reference": ref, "titre": data.titre, "description": data.description,
        "categorie": categorie, "urgence": urgence, "statut": "nouvelle", "quartier": data.quartier,
        "citoyen_id": user["_id"], "agent_id": None,
        "localisation": {"type": "Point", "coordinates": [data.lng, data.lat]},
        "photos": [],
        "historique": [{"statut": "nouvelle", "date": now, "par": user["_id"], "note": "Réclamation déposée"}],
        "ia": {"categorie_predite": analyse["categorie_predite"], "confiance": analyse["confiance"],
               "urgence_estimee": urgence,
               "doublon_de": doublon["_id"] if doublon else None,
               "score_similarite": doublon["score"] if doublon else None},
        "nb_soutiens": 0, "date_creation": now, "date_resolution": None,
    }
    db.claims.insert_one(claim)
    if doublon:
        db.claims.update_one({"_id": doublon["_id"]}, {"$inc": {"nb_soutiens": 1}})
    log_access(user["email"], "creation_reclamation", True, request, user["_id"])
    sync_claim_to_graph(ref, data.titre, categorie, urgence, "nouvelle", data.quartier, user["nom"],
                        doublon["reference"] if doublon else None, doublon["score"] if doublon else None)
    return {"reference": ref, "categorie": categorie, "urgence": urgence,
            "ia": analyse, "doublon": ser(doublon) if doublon else None}


@app.get("/api/claims", tags=["Réclamations"])
def list_claims(statut: Optional[Statut] = None, categorie: Optional[str] = Query(default=None, max_length=30),
                user=Depends(get_current_user)):
    """Liste filtrée selon le rôle : citoyen = les siennes, agent = son service, admin = toutes."""
    q: dict = {}
    if user["role"] == "citoyen":
        q["citoyen_id"] = user["_id"]
    elif user["role"] == "agent":
        q["categorie"] = {"$in": service_codes(user)}
    if statut:
        q["statut"] = statut
    if categorie:
        if "categorie" in q:
            q["categorie"] = {"$in": [c for c in q["categorie"]["$in"] if c == categorie]}
        else:
            q["categorie"] = categorie
    rows = db.claims.aggregate([
        {"$match": q}, {"$sort": {"date_creation": -1}}, {"$limit": 200},
        {"$lookup": {"from": "users", "localField": "citoyen_id", "foreignField": "_id", "as": "c"}},
        {"$addFields": {"citoyen_nom": {"$arrayElemAt": ["$c.nom", 0]}}},
        {"$project": {"c": 0, "historique": 0}},
    ])
    return ser(list(rows))


@app.get("/api/claims/{ref}", tags=["Réclamations"])
def get_claim(ref: str, user=Depends(get_current_user)):
    claim = load_claim(ref, user)
    comments = list(db.comments.aggregate([
        {"$match": {"claim_id": claim["_id"]}}, {"$sort": {"date": 1}},
        {"$lookup": {"from": "users", "localField": "auteur_id", "foreignField": "_id", "as": "a"}},
        {"$addFields": {"auteur": {"$arrayElemAt": ["$a.nom", 0]}, "role": {"$arrayElemAt": ["$a.role", 0]}}},
        {"$project": {"a": 0}},
    ]))
    rating = db.ratings.find_one({"claim_id": claim["_id"]})
    return ser({**claim, "commentaires": comments, "evaluation": rating})


@app.patch("/api/claims/{ref}/status", tags=["Réclamations"])
def change_status(ref: str, data: StatusIn, request: Request,
                  user=Depends(require_roles("agent", "admin"))):
    claim = load_claim(ref, user)
    allowed = {"nouvelle": {"en_cours", "rejetee"}, "en_cours": {"resolue", "rejetee"}}
    if data.statut not in allowed.get(claim["statut"], set()):
        raise HTTPException(400, f"Transition impossible : {claim['statut']} -> {data.statut}")
    if data.statut == "rejetee" and not data.note.strip():
        raise HTTPException(400, "Un motif est obligatoire pour rejeter une réclamation")
    now = datetime.utcnow()
    update = {"$set": {"statut": data.statut},
              "$push": {"historique": {"statut": data.statut, "date": now, "par": user["_id"],
                                       "note": data.note or "Changement de statut"}}}
    if user["role"] == "agent" and not claim.get("agent_id"):
        update["$set"]["agent_id"] = user["_id"]
    if data.statut == "resolue":
        update["$set"]["date_resolution"] = now
    db.claims.update_one({"_id": claim["_id"]}, update)
    log_access(user["email"], "changement_statut", True, request, user["_id"])
    sync_status_to_graph(ref, data.statut)
    return {"reference": ref, "statut": data.statut}


@app.post("/api/claims/{ref}/comments", status_code=201, tags=["Réclamations"])
def add_comment(ref: str, data: CommentIn, user=Depends(get_current_user)):
    claim = load_claim(ref, user)
    db.comments.insert_one({"claim_id": claim["_id"], "auteur_id": user["_id"],
                            "texte": data.texte, "date": datetime.utcnow()})
    return {"message": "Commentaire ajouté"}


@app.post("/api/claims/{ref}/rating", status_code=201, tags=["Réclamations"])
def rate_claim(ref: str, data: RatingIn, user=Depends(require_roles("citoyen"))):
    claim = load_claim(ref, user)
    if claim["statut"] != "resolue":
        raise HTTPException(400, "Vous pouvez évaluer uniquement une réclamation résolue")
    try:
        db.ratings.insert_one({"claim_id": claim["_id"], "citoyen_id": user["_id"], "note": data.note,
                               "commentaire": data.commentaire, "date": datetime.utcnow()})
    except DuplicateKeyError:
        raise HTTPException(409, "Cette réclamation a déjà été évaluée")
    return {"message": "Merci pour votre évaluation"}


@app.get("/api/claims/{ref}/cluster", tags=["Neo4j"])
def claim_cluster(ref: str, user=Depends(require_roles("agent", "admin"))):
    """Tous les signalements du même événement (parcours du graphe Neo4j)."""
    load_claim(ref, user)
    rows = graph_run(
        """MATCH (r:Reclamation {ref: $ref})-[:DOUBLON_DE*1..]-(x:Reclamation)
           RETURN DISTINCT x.ref AS reference, x.titre AS titre, x.statut AS statut ORDER BY reference""",
        ref=ref)
    if rows is None:
        raise HTTPException(503, "Neo4j indisponible")
    return rows


# --------------------------------------------------------------------- administration
@app.get("/api/stats", tags=["Tableau de bord"])
def stats(user=Depends(require_roles("admin", "agent"))):
    """Tableau de bord : agrégations MongoDB. Un agent ne voit que les catégories de son service."""
    scope = {"categorie": {"$in": service_codes(user)}} if user["role"] == "agent" else {}
    M = [{"$match": scope}] if scope else []
    JOURS = {"$divide": [{"$subtract": ["$date_resolution", "$date_creation"]}, 86400000]}

    par_categorie = list(db.claims.aggregate(M + [
        {"$group": {"_id": "$categorie", "total": {"$sum": 1},
                    "urgentes": {"$sum": {"$cond": [{"$eq": ["$urgence", "elevee"]}, 1, 0]}}}},
        {"$project": {"_id": 0, "categorie": "$_id", "total": 1, "urgentes": 1}}, {"$sort": {"total": -1}}]))
    par_statut = list(db.claims.aggregate(M + [
        {"$group": {"_id": "$statut", "total": {"$sum": 1}}},
        {"$project": {"_id": 0, "statut": "$_id", "total": 1}}]))
    par_urgence = list(db.claims.aggregate(M + [
        {"$match": {"statut": {"$in": ["nouvelle", "en_cours"]}}},
        {"$group": {"_id": "$urgence", "total": {"$sum": 1}}},
        {"$project": {"_id": 0, "urgence": "$_id", "total": 1}}]))
    # évolution mensuelle : réclamations déposées / résolues
    depuis = datetime.utcnow() - timedelta(days=366)
    deposees = {x["_id"]: x["n"] for x in db.claims.aggregate(M + [
        {"$match": {"date_creation": {"$gte": depuis}}},
        {"$group": {"_id": {"$dateToString": {"format": "%Y-%m", "date": "$date_creation"}}, "n": {"$sum": 1}}}])}
    resolues = {x["_id"]: x["n"] for x in db.claims.aggregate(M + [
        {"$match": {"statut": "resolue", "date_resolution": {"$gte": depuis}}},
        {"$group": {"_id": {"$dateToString": {"format": "%Y-%m", "date": "$date_resolution"}}, "n": {"$sum": 1}}}])}
    mois = sorted(set(deposees) | set(resolues))[-12:]
    par_mois = [{"mois": m, "deposees": deposees.get(m, 0), "resolues": resolues.get(m, 0)} for m in mois]

    par_quartier = list(db.claims.aggregate(M + [
        {"$group": {"_id": "$quartier", "total": {"$sum": 1},
                    "ouvertes": {"$sum": {"$cond": [{"$in": ["$statut", ["nouvelle", "en_cours"]]}, 1, 0]}},
                    "lng": {"$avg": {"$arrayElemAt": ["$localisation.coordinates", 0]}},
                    "lat": {"$avg": {"$arrayElemAt": ["$localisation.coordinates", 1]}}}},
        {"$project": {"_id": 0, "quartier": "$_id", "total": 1, "ouvertes": 1, "lng": 1, "lat": 1}}, {"$sort": {"total": -1}}]))

    # délai moyen par catégorie, comparé au délai cible du référentiel ($lookup)
    delais = list(db.claims.aggregate(M + [
        {"$match": {"statut": "resolue", "date_resolution": {"$ne": None}}},
        {"$group": {"_id": "$categorie", "delai_moyen": {"$avg": JOURS}, "nb": {"$sum": 1}}},
        {"$lookup": {"from": "categories", "localField": "_id", "foreignField": "code", "as": "cat"}},
        {"$project": {"_id": 0, "categorie": "$_id", "nb": 1, "delai_moyen": 1,
                      "cible": {"$arrayElemAt": ["$cat.delai_cible_jours", 0]}}},
        {"$sort": {"delai_moyen": -1}}]))
    global_delai = list(db.claims.aggregate(M + [
        {"$match": {"statut": "resolue", "date_resolution": {"$ne": None}}},
        {"$group": {"_id": None, "d": {"$avg": JOURS}}}]))
    # agents les plus actifs ($lookup vers users)
    agents = list(db.claims.aggregate(M + [
        {"$match": {"statut": "resolue", "agent_id": {"$ne": None}}},
        {"$group": {"_id": "$agent_id", "resolues": {"$sum": 1}, "delai_moyen": {"$avg": JOURS}}},
        {"$sort": {"resolues": -1}}, {"$limit": 5},
        {"$lookup": {"from": "users", "localField": "_id", "foreignField": "_id", "as": "u"}},
        {"$project": {"_id": 0, "nom": {"$arrayElemAt": ["$u.nom", 0]}, "service": {"$arrayElemAt": ["$u.service", 0]},
                      "resolues": 1, "delai_moyen": 1}}]))
    for x in delais + agents:
        x["delai_moyen"] = round(x["delai_moyen"], 1)
    notes = list(db.ratings.aggregate([
        *([{"$lookup": {"from": "claims", "localField": "claim_id", "foreignField": "_id", "as": "c"}},
           {"$match": {"c.categorie": {"$in": scope["categorie"]["$in"]}}}] if scope else []),
        {"$group": {"_id": "$note", "n": {"$sum": 1}}}]))
    distrib = {x["_id"]: x["n"] for x in notes}
    nb_eval = sum(distrib.values())
    moyenne = round(sum(k * v for k, v in distrib.items()) / nb_eval, 2) if nb_eval else None
    recentes = list(db.claims.find(scope, {"reference": 1, "titre": 1, "statut": 1, "urgence": 1, "quartier": 1,
                                           "categorie": 1, "date_creation": 1}).sort("date_creation", -1).limit(6))

    total = db.claims.count_documents(scope)
    par = {x["statut"]: x["total"] for x in par_statut}
    return ser({
        "total": total, "par_categorie": par_categorie, "par_statut": par_statut, "par_urgence": par_urgence,
        "par_mois": par_mois, "par_quartier": par_quartier, "delais": delais, "agents": agents,
        "recentes": recentes, "satisfaction": moyenne, "nb_evaluations": nb_eval,
        "notes": [{"note": n, "total": distrib.get(n, 0)} for n in (5, 4, 3, 2, 1)],
        "doublons_ia": db.claims.count_documents({**scope, "ia.doublon_de": {"$ne": None}}),
        "resolues": par.get("resolue", 0), "en_attente": par.get("nouvelle", 0), "en_cours": par.get("en_cours", 0),
        "taux_resolution": round(100 * par.get("resolue", 0) / total, 1) if total else 0,
        "delai_moyen": round(global_delai[0]["d"], 1) if global_delai and global_delai[0]["d"] is not None else None,
        "urgentes_ouvertes": next((x["total"] for x in par_urgence if x["urgence"] == "elevee"), 0),
        "ia": {"exemples": engine.n_train},
    })


@app.get("/api/admin/doublons", tags=["Tableau de bord"])
def doublons(user=Depends(require_roles("admin", "agent"))):
    """Groupes de doublons détectés par l'IA : réclamation d'origine + signalements rattachés ($lookup)."""
    scope = {"categorie": {"$in": service_codes(user)}} if user["role"] == "agent" else {}
    rows = list(db.claims.aggregate([
        {"$match": {**scope, "nb_soutiens": {"$gt": 0}}},
        {"$lookup": {"from": "claims", "localField": "_id", "foreignField": "ia.doublon_de", "as": "doublons"}},
        {"$project": {"reference": 1, "titre": 1, "statut": 1, "quartier": 1, "categorie": 1, "nb_soutiens": 1,
                      "doublons.reference": 1, "doublons.titre": 1, "doublons.ia.score_similarite": 1}},
        {"$sort": {"nb_soutiens": -1}}]))
    return ser(rows)


@app.get("/api/admin/logs", tags=["Administration"])
def admin_logs(limit: int = Query(default=50, ge=1, le=200), user=Depends(require_roles("admin"))):
    """Journal des accès (connexions, refus, actions sensibles)."""
    return ser(list(db.access_logs.find().sort("date", -1).limit(limit)))


# --------------------------------------------------------------------- frontend
@app.get("/", include_in_schema=False)
def index():
    return FileResponse(os.path.join(BASE_DIR, "static", "index.html"))
