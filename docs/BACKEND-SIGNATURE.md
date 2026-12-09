# Signature et paraphe des courriers — ce que le back doit fournir

> Document de référence pour l'équipe backend (passerelle `parseur-awp`).
> Rédigé le 2026-12-09, en accompagnement du module Angular
> `src/app/components/gec/signature/`.

---

## 1. Le besoin en une phrase

À la clôture d'une imputation, la **version finale** du fil est figée en PDF,
on désigne **un ou plusieurs signataires**, on réserve des **places de
signature** sur les pages, et le document peut au préalable être **paraphé
page par page** — le paraphe étant **optionnel**, choisi à la clôture.

## 2. Ce qui est déjà fait côté Angular

| Écran | Fichier | État |
|---|---|---|
| Assistant de clôture en 4 étapes | `signature/widgets/cloture-signature-modal/` | fait |
| Choix de la version finale (par document, pas par fichier) | `signature/versions-document.ts` | fait |
| Choix des signataires, rôles, ordre | étape 2 de l'assistant | fait |
| Interrupteur « soumettre au paraphe » + portée des pages | étape 3 | fait |
| Placement des cadres sur le PDF (glisser / redimensionner) | `signature/widgets/signature-atelier/` | fait |
| Écran du signataire (parapher tout / signer / refuser) | `signature/widgets/signer-document-modal/` | fait |
| Tracé : spécimen, dessin à la main, import d'une image détourée | `signature/widgets/signature-pad/` | fait |
| Incrustation dans le PDF (cartouches, paraphes, pages pivotées) | `signature/signature-pdf.ts` | fait |

**Mesure transitoire, à remplacer par les API ci-dessous :**

1. Le dossier de signature est sérialisé dans les **métadonnées du PDF**
   (champ `Subject`, préfixe `ARCHIVEPRO-SIGNATURE:`), et le document circule
   par le fil de la conversation. Chaque geste republie une nouvelle pièce par
   `api/:imputations/message`.
2. **Aucun contrôle de tour ni d'identité** : tout le monde peut signer et
   parapher. C'est la règle posée pour cette étape du projet ; elle sera levée
   quand le circuit sera persisté côté serveur.
3. Le spécimen de signature de l'utilisateur est gardé dans le
   `localStorage` du navigateur, donc perdu d'un poste à l'autre.

---

## 3. Endpoint n°1 — conversion en PDF (**bloquant**)

C'est le seul endpoint sans lequel la fonctionnalité reste incomplète : la
version finale du fil est un **.docx**, et un navigateur ne sait pas le
convertir fidèlement (polices, styles, mise en page de Word). Une pièce déjà
au format PDF ne passe pas par là.

```
POST  api/:imputations/version-finale-pdf
```

Corps (chiffré AES comme tout le reste) :

```json
{
  "imputation": "<uid de l'imputation>",
  "piece": "<id de la pièce à convertir>",
  "url": "<url de la pièce, pour information>"
}
```

Réponse :

```json
{
  "status": true,
  "data": {
    "url": "<url du PDF produit>",
    "nombre_page": 380,
    "sha256": "<empreinte du PDF>"
  }
}
```

**Points d'attention**

- Conversion par **LibreOffice headless** (`soffice --convert-to pdf`) ou par
  Word en interop. À confirmer : lequel est disponible sur la passerelle.
- Les pièces du document archivé peuvent être **protégées par mot de passe**
  (champ `password_file` de `piece_docs`, déjà exposé par l'API). Le PDF rendu
  ici doit être **déchiffré** : pdf-lib ne sait pas ouvrir un PDF chiffré, et
  l'incrustation échouerait sans message clair.
- Le PDF produit doit rester **accessible durablement** : il sert de source à
  chaque nouvelle apposition.

---

## 4. Endpoint n°2 — filiation des versions (**petit, à forte valeur**)

Chaque passage sur le poste republie un nouveau fichier : un document qui a
circulé chez cinq personnes laisse cinq pièces dans le fil. Pour les
regrouper, le front se rabat aujourd'hui sur le **nom** produit par le poste
(`<base>_<contributeur>_<horodatage>.docx`), ce qui marche mais reste une
heuristique.

L'information exacte existe déjà côté navigateur : `RetourEdition.pieceId`
porte l'identifiant de la pièce d'origine quand la contribution revient du
poste. Il suffit de l'accepter et de le stocker.

```
POST  api/:imputations/message        (multipart, déjà en service)
```

Champ à ajouter :

| Champ | Type | Sens |
|---|---|---|
| `piece_source` | string | id de la pièce dont ce fichier est une nouvelle version |

Et à **renvoyer** dans chaque fichier du fil, sous `piece_source` — le front le
lit déjà en priorité (`versions-document.ts`, fonction `cleDocument`).

Coût : une colonne, un champ en entrée, un champ en sortie. Bénéfice : la
filiation devient exacte, et le repli par le nom peut disparaître.

---

## 5. Le circuit de signature — modèle de données

### 5.1 Table `parapheur`

| Colonne | Type | Remarque |
|---|---|---|
| `uid` | uuid | clé |
| `imputation` | uuid | l'imputation clôturée |
| `document_nom` | varchar | nom lisible du PDF |
| `pdf_source` | varchar | URL du PDF figé, **jamais modifié** |
| `pdf_courant` | varchar | URL de la dernière version tamponnée |
| `sha256_source` | char(64) | empreinte du PDF figé |
| `nombre_pages` | int | |
| `statut` | enum | `BROUILLON`, `EN_COURS`, `TERMINE`, `REFUSE`, `ANNULE` |
| `avec_paraphe` | bool | choix fait à la clôture |
| `pages_paraphe` | json | tableau de numéros de page ; **vide = toutes** |
| `ordre` | enum | `SEQUENTIEL`, `PARALLELE` |
| `cree_par` | uuid | |
| `cree_le` | timestamp | |

### 5.2 Table `parapheur_signataire`

| Colonne | Type | Remarque |
|---|---|---|
| `uid` | uuid | |
| `parapheur` | uuid | |
| `compte` | uuid | compte de l'annuaire |
| `role` | enum | `SIGNATAIRE`, `PARAPHEUR`, `VISA` |
| `rang` | int | ordre de passage, à partir de 1 |
| `statut` | enum | `EN_ATTENTE`, `PARAPHE`, `SIGNE`, `REFUSE` |
| `motif_refus` | text | |
| `date_action` | timestamp | **heure serveur**, jamais celle du poste |
| `ip`, `user_agent` | varchar | trace probante |
| `moyen` | enum | `SPECIMEN`, `TRACE`, `IMPORT` — comment le tracé a été produit |
| `otp_valide` | bool | si l'OTP est exigé à la signature |
| `sha256_avant`, `sha256_apres` | char(64) | chaîne d'intégrité |

### 5.3 Table `parapheur_emplacement`

| Colonne | Type | Remarque |
|---|---|---|
| `uid` | uuid | |
| `parapheur` | uuid | |
| `signataire` | uuid | à qui la place revient |
| `type` | enum | `SIGNATURE`, `PARAPHE` |
| `page` | int | à partir de 1 ; pour un paraphe, page de référence du gabarit |
| `x`, `y`, `largeur`, `hauteur` | decimal(6,5) | **ratios de la page affichée, 0 à 1** |

> **Ne jamais stocker de pixels.** Un emplacement posé à 150 % de zoom doit
> retomber au même endroit à 50 %, sur un autre écran et dans le PDF produit.
> `x`/`y` désignent le coin **supérieur gauche**, comme à l'écran.

### 5.4 Table `parapheur_specimen`

| Colonne | Type |
|---|---|
| `compte` | uuid |
| `type` | enum `SIGNATURE`, `PARAPHE` |
| `image` | blob ou URL — PNG à fond transparent |
| `maj_le` | timestamp |

---

## 6. Les endpoints du circuit

Tous chiffrés AES comme le reste, `Authorization` porté par `access_token`.

### 6.1 Créer le circuit

```
POST  api/:parapheurs
```

```json
{
  "imputation": "<uid>",
  "piece": "<id de la pièce retenue comme version finale>",
  "document_nom": "Projet de reponse DGI.pdf",
  "avec_paraphe": true,
  "pages_paraphe": [],
  "ordre": "SEQUENTIEL",
  "signataires": [
    {"compte": "<uid>", "role": "SIGNATAIRE", "rang": 1},
    {"compte": "<uid>", "role": "PARAPHEUR",  "rang": 2}
  ],
  "emplacements": [
    {"signataire_rang": 1, "type": "SIGNATURE", "page": 380,
     "x": 0.08, "y": 0.84, "largeur": 0.26, "hauteur": 0.085},
    {"signataire_rang": 2, "type": "PARAPHE", "page": 1,
     "x": 0.87, "y": 0.93, "largeur": 0.09, "hauteur": 0.032}
  ]
}
```

Le serveur : fige le PDF, calcule son empreinte, crée les lignes, **incruste
les places réservées**, passe le circuit en `EN_COURS`, notifie le premier
rang (ou tout le monde si `PARALLELE`), et rend le `parapheur` complet.

### 6.2 Lire un circuit

```
GET  api/:parapheurs/detail?uid=<uid>
GET  api/:parapheurs?imputation=<uid>
GET  api/:parapheurs?compte=<uid>&statut=EN_COURS     → « ce que j'ai à signer »
```

### 6.3 Parapher

```
POST  api/:parapheurs/parapher
```

```json
{
  "parapheur": "<uid>",
  "signataire": "<uid de la ligne>",
  "trace": "data:image/png;base64,…",
  "enregistrer_specimen": true
}
```

**Un seul appel paraphe toutes les pages retenues.** Le serveur réplique le
gabarit sur chaque page de `pages_paraphe` (ou toutes si la liste est vide).
Sur un document de 380 pages, l'écran ne doit jamais demander 380 clics — et
l'API ne doit jamais demander 380 appels.

### 6.4 Signer

```
POST  api/:parapheurs/signer
```

```json
{
  "parapheur": "<uid>",
  "signataire": "<uid de la ligne>",
  "trace": "data:image/png;base64,…",
  "enregistrer_specimen": true,
  "otp": "123456"
}
```

### 6.5 Refuser

```
POST  api/:parapheurs/refuser
```

```json
{"parapheur": "<uid>", "signataire": "<uid>", "motif": "…"}
```

Le circuit passe en `REFUSE`, un message part dans le fil, l'émetteur est
notifié.

### 6.6 Spécimen

```
GET   api/:parapheurs/specimen?type=SIGNATURE
POST  api/:parapheurs/specimen     {"type": "SIGNATURE", "image": "data:image/png;base64,…"}
```

---

## 7. L'incrustation côté serveur — règles à respecter

Le front sait déjà le faire (`signature-pdf.ts`) et le code peut servir de
référence, mais **l'incrustation définitive doit se faire côté serveur** :
chaque signature doit sceller l'état précédent, et un PDF reconstruit depuis
des données venues du navigateur n'a aucune valeur probante.

1. **Toujours repartir de `pdf_source`**, jamais d'un PDF déjà tamponné, et
   redessiner l'ensemble des gestes connus. Sinon les cartouches se
   superposent et une place réservée transparaît sous la signature qui la
   remplit.
2. **Pages pivotées.** Les ratios décrivent la page *telle qu'on la voit* ;
   l'espace utilisateur du PDF, lui, ignore `/Rotate`. Conversion
   (w, h = taille de la boîte média, θ = rotation, vx/vy mesurés depuis le
   coin supérieur gauche de la page affichée) :

   | θ | x | y |
   |---|---|---|
   | 0 | `vx` | `h - vy` |
   | 90 | `vy` | `vx` |
   | 180 | `w - vx` | `vy` |
   | 270 | `w - vy` | `h - vx` |

   Le contenu doit en outre être dessiné avec une rotation de **θ** (sens
   anti-horaire) pour se lire à l'endroit, en ancrant chaque bloc sur l'image
   de son coin bas-gauche *vu à l'écran*.
3. **Intégrer chaque image de tracé une seule fois** et la référencer sur
   toutes les pages. Intégrée 380 fois, elle fait exploser la taille du
   fichier.
4. **Polices** : les polices PDF standard sont en WinAnsi. Un guillemet courbe
   ou un tiret long venu d'un copier-coller fait échouer l'écriture. Soit on
   assainit (voir `nettoyer()` dans `signature-pdf.ts`), soit on embarque une
   police Unicode.
5. Le **cartouche** contient : le tracé, le nom, la qualité, la date
   (**heure serveur**) et une référence du geste. Le **paraphe** reste
   minuscule : les initiales dans un cadre d'environ 70 × 30 pt.

---

## 8. Notifications

À brancher sur le module notifications existant (`io-*`). Le lien du mail
pointe sur le **lien profond** déjà en service :

```
https://<hôte>/gec/imputation/<uid de l'imputation>
```

Un signataire non connecté passe par l'authentification et revient
automatiquement sur la conversation (`protect/retour-url.ts`). Si un écran
dédié `/gec/parapheur/<uid>` est souhaité, il se branchera de la même façon.

Relances : à l'échéance, puis périodiquement, avec un délai au bout duquel
l'émetteur peut reprendre la main sur un signataire qui ne répond pas.

---

## 9. Ce qui reste à trancher avec le client

1. **OTP à la signature** — la brique existe déjà (`/auth/confirme-auth-otp`,
   `double_auth` au niveau société). Oui ou non ?
2. **Circuits types par type de document** — une « Note de service » part
   toujours Chef de service → SG → DG. À prévoir dans `/records-management`.
3. **Page de garde « certificat de signature » + QR de vérification** —
   attendue, ou superflue pour un usage interne ?
4. **La clôture est-elle bloquée** tant que le circuit n'est pas terminé, ou
   enregistrée tout de suite avec un badge « En signature (2/3) » ? *(le front
   fait aujourd'hui la seconde)*
5. **LibreOffice ou Word côté serveur** pour la conversion — c'est ce qui
   conditionne le calendrier.

## 10. Valeur juridique — à dire au client sans détour

Ce qui est construit est une **signature électronique simple** : opposable en
interne, recevable comme commencement de preuve par écrit. Ce n'est pas une
signature *qualifiée* au sens d'un certificat délivré par un prestataire
agréé. Le modèle ci-dessus accueille la seconde sans être refait, parce que le
PDF aplati et la trace d'audit restent deux choses séparées.
