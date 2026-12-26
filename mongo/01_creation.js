// =====================================================================
// 01_creation.js : création de la base, des collections (avec règles
// de validation JSON Schema) et des index.
// Exécution : mongosh < 01_creation.js   (ou: load("01_creation.js"))
// =====================================================================

const dbr = db.getSiblingDB("reclamations_citoyennes");
dbr.dropDatabase();

// ---------- users ----------
dbr.createCollection("users", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["nom", "email", "mot_de_passe", "role", "date_inscription"],
    properties: {
      nom: { bsonType: "string", minLength: 2 },
      email: { bsonType: "string", pattern: "^.+@.+\\..+$" },
      mot_de_passe: { bsonType: "string", description: "hash bcrypt" },
      role: { enum: ["citoyen", "agent", "admin"] },
      service: { bsonType: ["string", "null"] },
      quartier: { bsonType: ["string", "null"] },
      actif: { bsonType: "bool" },
      date_inscription: { bsonType: "date" }
    }
  }}
});

// ---------- categories ----------
dbr.createCollection("categories", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["code", "libelle", "service"],
    properties: {
      code: { bsonType: "string" },
      libelle: { bsonType: "string" },
      service: { bsonType: "string" },
      delai_cible_jours: { bsonType: "int", minimum: 1 }
    }
  }}
});

// ---------- claims (réclamations) ----------
dbr.createCollection("claims", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["titre", "description", "categorie", "urgence", "statut",
               "citoyen_id", "localisation", "date_creation"],
    properties: {
      reference: { bsonType: "string", pattern: "^REC-[0-9]{4}-[0-9]{4}$" },
      nb_soutiens: { bsonType: "int", minimum: 0, description: "nombre de doublons / citoyens ayant soutenu" },
      titre: { bsonType: "string", minLength: 5 },
      description: { bsonType: "string", minLength: 10 },
      categorie: { bsonType: "string" },
      urgence: { enum: ["faible", "moyenne", "elevee"] },
      statut: { enum: ["nouvelle", "en_cours", "resolue", "rejetee"] },
      quartier: { bsonType: "string" },
      citoyen_id: { bsonType: "objectId" },
      agent_id: { bsonType: ["objectId", "null"] },
      localisation: {
        bsonType: "object",
        required: ["type", "coordinates"],
        properties: {
          type: { enum: ["Point"] },
          coordinates: { bsonType: "array", minItems: 2, maxItems: 2 }
        }
      },
      photos: { bsonType: "array", items: { bsonType: "string" } },
      historique: {
        bsonType: "array",
        items: {
          bsonType: "object",
          required: ["statut", "date"],
          properties: {
            statut: { enum: ["nouvelle", "en_cours", "resolue", "rejetee"] },
            date: { bsonType: "date" },
            par: { bsonType: ["objectId", "null"] },
            note: { bsonType: "string" }
          }
        }
      },
      ia: {
        bsonType: "object",
        properties: {
          categorie_predite: { bsonType: "string" },
          confiance: { bsonType: "number" },
          urgence_estimee: { enum: ["faible", "moyenne", "elevee"] },
          doublon_de: { bsonType: ["objectId", "null"] },
          score_similarite: { bsonType: ["number", "null"] }
        }
      },
      date_creation: { bsonType: "date" },
      date_resolution: { bsonType: ["date", "null"] }
    }
  }}
});

// ---------- comments ----------
dbr.createCollection("comments", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["claim_id", "auteur_id", "texte", "date"],
    properties: {
      claim_id: { bsonType: "objectId" },
      auteur_id: { bsonType: "objectId" },
      texte: { bsonType: "string", minLength: 2 },
      date: { bsonType: "date" }
    }
  }}
});

// ---------- ratings (évaluations) ----------
dbr.createCollection("ratings", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["claim_id", "citoyen_id", "note", "date"],
    properties: {
      claim_id: { bsonType: "objectId" },
      citoyen_id: { bsonType: "objectId" },
      note: { bsonType: "int", minimum: 1, maximum: 5 },
      commentaire: { bsonType: "string" },
      date: { bsonType: "date" }
    }
  }}
});

// ---------- access_logs (journalisation sécurité) ----------
dbr.createCollection("access_logs", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["email", "action", "succes", "date"],
    properties: {
      user_id: { bsonType: ["objectId", "null"] },
      email: { bsonType: "string" },
      action: { enum: ["login", "logout", "acces_refuse", "creation_reclamation", "changement_statut"] },
      succes: { bsonType: "bool" },
      ip: { bsonType: "string" },
      date: { bsonType: "date" }
    }
  }}
});

// =====================  INDEX  =====================
dbr.users.createIndex({ email: 1 }, { unique: true });
dbr.users.createIndex({ role: 1 });
dbr.categories.createIndex({ code: 1 }, { unique: true });

dbr.claims.createIndex({ reference: 1 }, { unique: true });
dbr.claims.createIndex({ statut: 1, urgence: 1 });
dbr.claims.createIndex({ citoyen_id: 1, date_creation: -1 });
dbr.claims.createIndex({ categorie: 1, quartier: 1 });
dbr.claims.createIndex({ localisation: "2dsphere" });
dbr.claims.createIndex({ titre: "text", description: "text" });

dbr.comments.createIndex({ claim_id: 1, date: 1 });
dbr.ratings.createIndex({ claim_id: 1 }, { unique: true });   // 1 évaluation par réclamation
dbr.access_logs.createIndex({ email: 1, date: -1 });
dbr.access_logs.createIndex({ date: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 }); // purge 180 j

print("Base 'reclamations_citoyennes' créée : collections + validation + index OK");
