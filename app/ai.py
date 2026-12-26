"""Module IA du projet (scikit-learn, exécution 100 % locale).

Trois fonctions, exactement celles demandées par le sujet :
  1. classify()        : classer la réclamation par thème (TF-IDF + régression logistique)
  2. estimate_urgency(): estimer l'urgence (règles à mots-clés pondérés, explicables)
  3. find_duplicate()  : détecter les doublons (similarité cosinus TF-IDF + distance GPS)

Données d'entrée : titre + description (+ position GPS pour les doublons).
Résultat : stocké dans le sous-document `ia` de la réclamation (MongoDB)
           et dans le graphe Neo4j (relation DOUBLON_DE).
"""
import math
import unicodedata
from typing import Optional

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.pipeline import make_pipeline


def norm(text: str) -> str:
    """Minuscules + suppression des accents."""
    t = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in t if not unicodedata.combining(c))


# mots vides français (sans accents, car le texte est normalisé avant)
FR_STOP = [
    "le", "la", "les", "un", "une", "des", "du", "de", "et", "en", "au", "aux", "ce", "cet", "cette",
    "ces", "dans", "sur", "sous", "par", "pour", "avec", "sans", "qui", "que", "est", "sont", "pas",
    "plus", "tres", "depuis", "il", "elle", "ils", "se", "sa", "son", "ses", "leur", "mais", "ou",
    "ne", "ya", "devant", "ont", "ete", "faut", "fait", "tout", "toute", "toutes", "tous", "aussi",
]

# Petit corpus d'amorçage (le modèle s'enrichit des réclamations présentes dans MongoDB)
SEED = [
    ("nid de poule profond sur la chaussée", "voirie"),
    ("trou dans la route dangereux pour les voitures", "voirie"),
    ("chaussée dégradée avec fissures et affaissement", "voirie"),
    ("trottoir cassé dalles soulevées", "voirie"),
    ("bitume abîmé après les travaux", "voirie"),
    ("route défoncée sur l'avenue principale", "voirie"),
    ("feu tricolore en panne au carrefour", "signalisation"),
    ("panneau stop arraché à l'intersection", "signalisation"),
    ("passage piéton effacé marquage au sol", "signalisation"),
    ("panneau de signalisation tombé", "signalisation"),
    ("ralentisseur dos d'âne manquant devant l'école", "signalisation"),
    ("feu rouge qui clignote en permanence", "signalisation"),
    ("lampadaire éteint dans la rue", "eclairage"),
    ("rue sombre sans éclairage la nuit", "eclairage"),
    ("poteau électrique avec câble tombé", "eclairage"),
    ("ampoule du réverbère grillée", "eclairage"),
    ("plusieurs lampadaires ne fonctionnent plus", "eclairage"),
    ("éclairage public qui clignote", "eclairage"),
    ("déchets accumulés devant le marché", "proprete"),
    ("poubelles débordantes non vidées", "proprete"),
    ("décharge sauvage de gravats sur un terrain", "proprete"),
    ("ordures et sacs poubelle dans la rue", "proprete"),
    ("conteneur à verre cassé ou renversé", "proprete"),
    ("dépôt d'immondices et mauvaises odeurs", "proprete"),
    ("arbre penché risque de chute", "espaces_verts"),
    ("pelouse du jardin public non tondue", "espaces_verts"),
    ("branches d'arbre sur le trottoir", "espaces_verts"),
    ("parc mal entretenu herbes hautes", "espaces_verts"),
    ("bancs cassés dans le jardin public", "espaces_verts"),
    ("haies envahissantes et plantes mortes", "espaces_verts"),
    ("fuite d'eau sur le trottoir", "assainissement"),
    ("égout bouché et débordement d'eaux usées", "assainissement"),
    ("avaloir bouché rue inondée", "assainissement"),
    ("mauvaise odeur de bouche d'égout", "assainissement"),
    ("canalisation cassée eau qui coule", "assainissement"),
    ("inondation après la pluie eau stagnante", "assainissement"),
]

# Urgence : mots-clés (radicaux sans accents) -> points. Score >= 4 : élevée, >= 2 : moyenne.
URGENCY_WEIGHTS = {
    "danger": 3, "accident": 3, "bless": 3, "incendie": 3, "sanitaire": 3, "electr": 3, "urgen": 3,
    "enfant": 2, "inond": 2, "tomb": 2, "chute": 2, "cable": 2, "fuite": 2, "panne": 2, "arrach": 2,
    "tricolore": 2, "stop": 2, "menac": 2, "risque": 2, "insecur": 2,
    "ecole": 1, "egout": 1, "profond": 1, "sombre": 1, "eteint": 1, "debord": 1, "odeur": 1,
    "esthetiq": -2, "herbe": -1, "pelouse": -1, "banc": -1, "clignot": -1,
}
CATEGORY_BASE = {"assainissement": 1, "signalisation": 1, "voirie": 1}


def haversine_m(lng1, lat1, lng2, lat2) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


class AIEngine:
    def __init__(self):
        self.model = None
        self.n_train = 0

    # ------------------------------------------------------------------ entraînement
    def train(self, claims_col=None) -> int:
        texts = [norm(t) for t, _ in SEED]
        labels = [c for _, c in SEED]
        if claims_col is not None:
            for d in claims_col.find({}, {"titre": 1, "description": 1, "categorie": 1}):
                texts.append(norm(d["titre"] + " " + d["description"]))
                labels.append(d["categorie"])
        self.model = make_pipeline(
            TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, stop_words=FR_STOP),
            LogisticRegression(max_iter=1000, C=10),
        )
        self.model.fit(texts, labels)
        self.n_train = len(texts)
        return self.n_train

    # ------------------------------------------------------------------ 1. classification
    def classify(self, text: str):
        if self.model is None:
            self.train()
        proba = self.model.predict_proba([norm(text)])[0]
        i = int(proba.argmax())
        return str(self.model.classes_[i]), float(round(proba[i], 2))

    # ------------------------------------------------------------------ 2. urgence
    def estimate_urgency(self, text: str, categorie: Optional[str] = None):
        t = norm(text)
        score = CATEGORY_BASE.get(categorie or "", 0)
        found = []
        for stem, pts in URGENCY_WEIGHTS.items():
            if stem in t:
                score += pts
                found.append(stem)
        level = "elevee" if score >= 4 else "moyenne" if score >= 2 else "faible"
        return level, found, score

    # ------------------------------------------------------------------ 3. doublons
    def find_duplicate(self, claims_col, categorie, lng, lat, text, seuil=0.25, rayon_m=500):
        cands = list(claims_col.find(
            {"categorie": categorie, "statut": {"$in": ["nouvelle", "en_cours"]}},
            {"reference": 1, "titre": 1, "description": 1, "localisation": 1, "ia.doublon_de": 1},
        ).limit(500))
        near = [c for c in cands
                if haversine_m(lng, lat, *c["localisation"]["coordinates"]) <= rayon_m]
        if not near:
            return None
        docs = [norm(c["titre"] + " " + c["description"]) for c in near]
        try:
            vec = TfidfVectorizer(stop_words=FR_STOP, ngram_range=(1, 2))
            x = vec.fit_transform(docs + [norm(text)])
        except ValueError:
            return None
        sims = cosine_similarity(x[-1], x[:-1])[0]
        best = int(sims.argmax())
        if float(sims[best]) < seuil:
            return None
        c = near[best]
        original_id = (c.get("ia") or {}).get("doublon_de")
        if original_id:                       # on rattache toujours à la réclamation d'origine
            orig = claims_col.find_one({"_id": original_id}, {"reference": 1, "titre": 1})
            if orig:
                c = orig
        return {"_id": c["_id"], "reference": c["reference"], "titre": c["titre"],
                "score": float(round(float(sims[best]), 2))}

    # ------------------------------------------------------------------ analyse complète
    def analyze_text(self, titre: str, description: str):
        text = titre + " " + description
        cat, conf = self.classify(text)
        urg, mots, score = self.estimate_urgency(text, cat)
        return {"categorie_predite": cat, "confiance": conf, "urgence_estimee": urg, "mots_cles": mots}


engine = AIEngine()
