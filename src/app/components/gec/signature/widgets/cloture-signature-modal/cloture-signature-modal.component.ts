import {CommonModule} from '@angular/common';
import {Component, EventEmitter, HostListener, Input, OnInit, Output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {NzSelectModule} from 'ng-zorro-antd/select';
import {ToastrService} from 'ngx-toastr';

import {environment} from '../../../../../../environments/environment';
import {Authorization} from '../../../../../protect/authorization.service';
import {HttpService} from '../../../../../core/http.service';
import {FeatherIconComponent} from '../../../../../shared/components/ui/feather-icon/feather-icon.component';
import {Imputation, IMPUTATION_CLOTURE_URL, IMPUTATION_MESSAGE_URL} from '../../../imputation/imputation-api';
import {SignatureAtelierComponent} from '../signature-atelier/signature-atelier.component';
import {
    DocumentDeTravail, documentsDeTravail, VersionPiece, versionParDefaut,
} from '../../versions-document';
import {
    couleurSignataire, DossierSignature, dossierVide, emplacementParapheParDefaut,
    emplacementsParDefaut, initialesDe, LigneSignataire, nouvelId, OrdreCircuit,
    pagesAParapher, parapheurs, ROLE_LIBELLES, RoleSignataire, CONVERTIR_WORD_PDF_URL,
} from '../../signature-api';
import {produirePdfSigne} from '../../signature-pdf';
import {
    Occupation,
    coinParaphe,
    occupationPage,
    ouvrirPourAnalyse,
    pagesEchantillon,
    ySignature,
} from '../../zones-libres';
import {
    ACTION_AJOUT,
    PARAPHEURS_PIECE_URL,
    SIGNATAIRES_PIECE_URL,
    lignesParapheurs,
    payloadParapheurs,
    payloadSignataires,
    reponseOk,
    uidPieceDepuisReponse,
    uidsLignesDepuisReponse,
} from '../../signature-serveur';

/**
 * Assistant de clôture d'une imputation avec mise en signature.
 *
 * Quatre étapes, dans l'ordre du raisonnement de l'émetteur :
 *   1. quelle version du fil est la version finale ;
 *   2. qui signe, dans quel ordre ;
 *   3. le document passe-t-il au paraphe page par page ;
 *   4. où les signatures se posent sur les pages.
 *
 * ── CE QUE FAIT LA VALIDATION ─────────────────────────────────────────────
 * Le PDF est produit avec ses **places réservées** visibles, publié dans le
 * fil comme pièce d'un message, puis l'imputation est clôturée par l'endpoint
 * habituel. Le circuit lui-même n'est pas encore persisté côté serveur : le
 * dossier voyage dans les métadonnées du PDF (voir `signature-pdf.ts`) et
 * **tout le monde peut signer**, sans contrôle de tour. C'est la règle posée
 * pour cette étape du projet ; signature-backend.txt décrit ce qu'il faut
 * construire pour la lever.
 */
@Component({
    selector: 'app-cloture-signature-modal',
    imports: [CommonModule, FormsModule, NzSelectModule, FeatherIconComponent, SignatureAtelierComponent],
    templateUrl: './cloture-signature-modal.component.html',
    styleUrl: './cloture-signature-modal.component.scss',
})
export class ClotureSignatureModalComponent implements OnInit {

    @Input() imputation: Imputation | null = null;

    @Output() modalOpen = new EventEmitter<boolean>();
    /** La clôture a été enregistrée : la liste doit se rafraîchir. */
    @Output() cloture = new EventEmitter<void>();

    private users: any = null;

    etape = 1;
    erreur = '';
    enCours = false;
    /** Libellé de l'opération en cours, affiché pendant les attentes longues. */
    travail = '';

    // ── Étape 1 ───────────────────────────────────────────────────────────
    documents: DocumentDeTravail[] = [];
    documentChoisi: DocumentDeTravail | null = null;
    versionChoisie: VersionPiece | null = null;
    /** Clés des documents dont l'historique des versions est déplié. */
    deplies = new Set<string>();

    /** Octets du PDF de référence, une fois obtenu. */
    pdfSource: Uint8Array | null = null;

    // ── Étape 2 ───────────────────────────────────────────────────────────
    comptes: { label: string; value: string; fonction: string; email: string }[] = [];
    chargementComptes = false;
    compteAAjouter = '';

    /** Mot de clôture, pour une clôture sans mise à la signature. */
    commentaireCloture = '';

    // ── Étape 3 ───────────────────────────────────────────────────────────
    /** « toutes », « sauf-derniere » ou « choix ». */
    porteeParaphe: 'toutes' | 'sauf-derniere' | 'choix' = 'toutes';
    pagesSaisies = '';

    // ── Le dossier en construction ────────────────────────────────────────
    dossier: DossierSignature = dossierVide('', '');

    constructor(
        private autor: Authorization,
        private httService: HttpService,
        private toast: ToastrService,
    ) {
    }

    ngOnInit(): void {
        this.users = this.autor.getInfosUsers();
        this.dossier = dossierVide(this.imputation?.uid || '', this.users?.uid || '');

        this.documents = documentsDeTravail(this.imputation);
        const defaut = versionParDefaut(this.documents);
        if (defaut) {
            this.documentChoisi = defaut.document;
            this.versionChoisie = defaut.version;
        }

        this.chargerComptes();
    }

    @HostListener('document:keydown.escape')
    surEchap(): void {
        this.fermer();
    }

    fermer(): void {
        if (this.enCours) return;
        this.modalOpen.emit(false);
    }

    // ══ Étape 1 — la version finale ═══════════════════════════════════════

    /** Un seul document : il n'y a rien à choisir, on le dit au lieu de l'exiger. */
    get choixEvident(): boolean {
        return this.documents.length === 1;
    }

    deplie(cle: string): boolean {
        return this.deplies.has(cle);
    }

    basculerVersions(cle: string): void {
        if (this.deplies.has(cle)) {
            this.deplies.delete(cle);
        } else {
            this.deplies.add(cle);
        }
    }

    choisirDocument(document: DocumentDeTravail): void {
        this.documentChoisi = document;
        this.versionChoisie = document.versions[0];
        this.pdfSource = null;
    }

    choisirVersion(document: DocumentDeTravail, version: VersionPiece): void {
        this.documentChoisi = document;
        this.versionChoisie = version;
        this.pdfSource = null;
    }

    estChoisie(version: VersionPiece): boolean {
        return this.versionChoisie?.fichier?.id === version.fichier.id;
    }

    /**
     * Uid de la pièce à convertir. `fichier.id` est l'identifiant d'affichage,
     * qui n'est pas toujours l'uid attendu par l'API : on cherche donc l'uid
     * dans la donnée brute avant de s'y rabattre.
     */
    private uidPieceDe(version: VersionPiece): string {
        const brut = version.fichier.raw || {};
        return String(
            brut.uid_piece || brut.uid
            || brut.piece_docs?.uid || brut.piece_jointe?.uid
            || version.fichier.id || ''
        );
    }

    /**
     * Lien du PDF produit. La forme de la réponse n'étant pas documentée, on
     * ratisse les emplacements plausibles plutôt que de parier sur un seul.
     */
    private lienPdfDepuisReponse(res: any): string {
        const corps = res?.body?.data ?? res?.body ?? res;
        if (typeof corps === 'string') return corps;
        const candidats = [
            corps?.url, corps?.fichier, corps?.lien, corps?.url_file_piece,
            corps?.url_pdf, corps?.pdf, corps?.chemin,
            corps?.piece_docs?.url_file_piece, corps?.data?.url, corps?.data?.fichier,
        ];
        for (const c of candidats) {
            if (typeof c === 'string' && c.trim()) return c.trim();
        }
        return '';
    }

    /**
     * Obtient les octets du PDF de référence.
     *
     * Une pièce déjà au format PDF est prise telle quelle. Un document
     * bureautique doit être converti, et **cela ne peut pas se faire dans le
     * navigateur** : un .docx rendu fidèlement suppose les polices, la mise en
     * page et les styles de Word. L'endpoint de conversion est donc
     * indispensable ; tant qu'il n'existe pas, on le dit clairement plutôt que
     * de produire un PDF approximatif.
     */
    private async obtenirPdf(): Promise<boolean> {
        if (this.pdfSource) return true;
        const version = this.versionChoisie;
        if (!version) {
            this.erreur = 'Choisissez la version à signer.';
            return false;
        }

        this.enCours = true;
        this.erreur = '';

        try {
            if ((version.fichier.extension || '').toLowerCase() === 'pdf') {
                this.travail = 'Récupération du document…';
                const reponse = await fetch(version.fichier.url);
                if (!reponse.ok) throw new Error('telechargement');
                this.pdfSource = new Uint8Array(await reponse.arrayBuffer());
                return true;
            }

            this.travail = 'Conversion du document en PDF…';
            // Contrat : POST api/:imputations/convertir-word-pdf { uid_piece }.
            const uidPiece = this.uidPieceDe(version);
            if (!uidPiece) throw new Error('piece');

            const res: any = await this.httService.postData(
                CONVERTIR_WORD_PDF_URL,
                {uid_piece: uidPiece},
                this.users?.access_token || ''
            ).toPromise();

            const lien = this.lienPdfDepuisReponse(res);
            if (!(res?.body?.status || res?.body?.success) || !lien) {
                throw new Error('conversion');
            }
            const fichier = await fetch(lien);
            this.pdfSource = new Uint8Array(await fichier.arrayBuffer());
            return true;

        } catch {
            this.erreur = (version.fichier.extension || '').toLowerCase() === 'pdf'
                ? "Ce document n'a pas pu être récupéré. Vérifiez qu'il est toujours disponible."
                : "La conversion de ce document en PDF a échoué. Réessayez ; "
                + 'si cela persiste, déposez la version finale au format PDF dans le fil, '
                + 'puis relancez la clôture.';
            return false;
        } finally {
            this.enCours = false;
            this.travail = '';
        }
    }

    // ══ Étape 2 — les signataires ═════════════════════════════════════════

    private chargerComptes(): void {
        const idsociete = this.users?.datasociete?.uid || '';
        this.chargementComptes = true;

        this.httService.getData(
            `${environment.api_url}auth/:liste-des-comptes?idsociete=${idsociete}&idpersonnel=`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.chargementComptes = false;
                if (!(res?.body?.status || res?.body?.success)) return;
                this.comptes = (res.body.data || []).map((e: any) => {
                    const p = e?.datapersonnel || e || {};
                    const nom = `${p?.nom || ''} ${p?.prenom || ''}`.trim();
                    const email = p?.emailAgent || p?.email || e?.email || e?.login || '';
                    const fonction = p?.libelle_fonction || p?.fonction?.libelle_fonction
                        || p?.fonction || e?.datafonction?.libelle_fonction || '';
                    return {label: nom || email || '—', value: e?.uid || e?.id, fonction, email};
                }).filter((c: any) => c.value);
            })
            .catch(() => {
                this.chargementComptes = false;
            });
    }

    /** Comptes encore proposables : on n'ajoute pas deux fois la même personne. */
    get comptesDisponibles(): any[] {
        const pris = new Set(this.dossier.signataires.map(s => s.compte));
        return this.comptes.filter(c => !pris.has(c.value));
    }

    ajouterSignataire(): void {
        const compte = this.comptes.find(c => c.value === this.compteAAjouter);
        if (!compte) return;

        this.dossier.signataires.push({
            id: nouvelId('sig'),
            compte: compte.value,
            nom: compte.label,
            fonction: compte.fonction || '',
            email: compte.email || '',
            role: 'SIGNATAIRE',
            rang: this.dossier.signataires.length + 1,
            statut: 'EN_ATTENTE',
            motifRefus: '',
            dateAction: '',
            trace: '',
            traceParaphe: '',
        });

        this.compteAAjouter = '';
        this.reindexer();
    }

    retirerSignataire(ligne: LigneSignataire): void {
        this.dossier.signataires = this.dossier.signataires.filter(s => s.id !== ligne.id);
        // Les places de cette personne n'ont plus de titulaire : elles partent
        // avec elle, sinon le PDF porterait un cadre orphelin.
        this.dossier.emplacements = this.dossier.emplacements.filter(e => e.signataire !== ligne.id);
        this.reindexer();
    }

    monter(ligne: LigneSignataire): void {
        const i = this.dossier.signataires.indexOf(ligne);
        if (i <= 0) return;
        const liste = this.dossier.signataires;
        [liste[i - 1], liste[i]] = [liste[i], liste[i - 1]];
        this.reindexer();
    }

    descendre(ligne: LigneSignataire): void {
        const i = this.dossier.signataires.indexOf(ligne);
        if (i < 0 || i >= this.dossier.signataires.length - 1) return;
        const liste = this.dossier.signataires;
        [liste[i], liste[i + 1]] = [liste[i + 1], liste[i]];
        this.reindexer();
    }

    changerRole(ligne: LigneSignataire, role: RoleSignataire): void {
        ligne.role = role;
        // Un parapheur seul n'a pas de bloc de signature : on retire le sien,
        // et on le rend s'il redevient signataire.
        if (role === 'PARAPHEUR' || role === 'VISA') {
            this.dossier.emplacements = this.dossier.emplacements
                .filter(e => !(e.signataire === ligne.id && e.type === 'SIGNATURE'));
        }
    }

    changerOrdre(ordre: OrdreCircuit): void {
        this.dossier.ordre = ordre;
    }

    private reindexer(): void {
        this.dossier.signataires.forEach((s, i) => s.rang = i + 1);
    }

    couleur(ligne: LigneSignataire): string {
        return couleurSignataire(ligne.rang);
    }

    roleLibelle(role: RoleSignataire): string {
        return ROLE_LIBELLES[role];
    }

    get roles(): RoleSignataire[] {
        return ['SIGNATAIRE', 'PARAPHEUR', 'VISA'];
    }

    get signatairesEffectifs(): number {
        return this.dossier.signataires.filter(s => s.role === 'SIGNATAIRE').length;
    }

    // ══ Étape 3 — le paraphe ══════════════════════════════════════════════

    basculerParaphe(): void {
        this.dossier.avecParaphe = !this.dossier.avecParaphe;
        this.recalculerPagesParaphe();
    }

    changerPortee(portee: 'toutes' | 'sauf-derniere' | 'choix'): void {
        this.porteeParaphe = portee;
        this.recalculerPagesParaphe();
    }

    /**
     * Traduit le choix de portée en liste de pages.
     *
     * « Toutes » laisse la liste vide : c'est la convention du modèle, elle
     * évite de stocker 380 numéros et reste juste si le document change.
     */
    recalculerPagesParaphe(): void {
        const total = this.dossier.nombrePages || 0;

        if (!this.dossier.avecParaphe || this.porteeParaphe === 'toutes') {
            this.dossier.pagesParaphe = [];
            return;
        }

        if (this.porteeParaphe === 'sauf-derniere') {
            this.dossier.pagesParaphe = Array.from({length: Math.max(0, total - 1)}, (_, i) => i + 1);
            return;
        }

        this.dossier.pagesParaphe = this.analyserPages(this.pagesSaisies, total);
    }

    /** « 1-3, 7, 12-15 » → [1,2,3,7,12,13,14,15], bornes du document comprises. */
    private analyserPages(saisie: string, total: number): number[] {
        const pages = new Set<number>();
        (saisie || '').split(',').forEach(bloc => {
            const net = bloc.trim();
            if (!net) return;
            const tiret = net.indexOf('-');
            if (tiret > 0) {
                const debut = parseInt(net.slice(0, tiret), 10);
                const fin = parseInt(net.slice(tiret + 1), 10);
                if (!isNaN(debut) && !isNaN(fin)) {
                    for (let p = Math.min(debut, fin); p <= Math.max(debut, fin); p++) pages.add(p);
                }
                return;
            }
            const seule = parseInt(net, 10);
            if (!isNaN(seule)) pages.add(seule);
        });
        return Array.from(pages)
            .filter(p => p >= 1 && (!total || p <= total))
            .sort((a, b) => a - b);
    }

    /**
     * L'analyse du contenu des pages n'a lieu qu'une fois : elle est longue,
     * et `preparerEmplacements()` est rappelé à chaque entrée sur l'étape.
     */
    private zonesAnalysees = false;

    /**
     * La personne qui clôture a-t-elle vérifié les emplacements ?
     *
     * Exigé avant de valider : c'est la DERNIÈRE occasion de corriger un
     * cadre. Une fois le document mis à la signature, les places ne bougent
     * plus — les déplacer après coup supposerait d'effacer ce qui est déjà
     * dessiné dans la page, donc de détruire ce qui se trouve dessous.
     */
    placementsVerifies = false;

    /** Page que l'atelier doit afficher, quand on y conduit l'utilisateur. */
    pageDemandee: number | null = null;

    /** Conduit l'atelier sur la page qui porte les signatures. */
    voirPageSignatures(): void {
        const place = this.dossier.emplacements.find(e => e.type === 'SIGNATURE');
        this.pageDemandee = place?.page || this.dossier.nombrePages || 1;
    }

    /** Conduit l'atelier sur la première page à parapher. */
    voirPageParaphes(): void {
        this.pageDemandee = pagesAParapher(this.dossier)[0] || 1;
    }

    get nombrePagesParaphees(): number {
        return pagesAParapher(this.dossier).length;
    }

    get listeParapheurs(): LigneSignataire[] {
        return parapheurs(this.dossier);
    }

    initiales(ligne: LigneSignataire): string {
        return initialesDe(ligne.nom);
    }

    // ══ Étape 4 — les emplacements ════════════════════════════════════════

    /**
     * Pose les places manquantes.
     *
     * Appelé à chaque entrée sur l'étape : il y a TOUJOURS des places
     * réservées, même si l'émetteur ne touche à rien — c'est précisément la
     * demande « prévoir des places pour les signatures directes ».
     */
    private preparerEmplacements(): void {
        const signataires = this.dossier.signataires;

        // Signatures manquantes (nouveau signataire ajouté après coup).
        const avecPlace = new Set(
            this.dossier.emplacements.filter(e => e.type === 'SIGNATURE').map(e => e.signataire)
        );
        const sansPlace = signataires.filter(s => s.role === 'SIGNATAIRE' && !avecPlace.has(s.id));
        if (sansPlace.length) {
            const nouvelles = emplacementsParDefaut(sansPlace, this.dossier.nombrePages);
            // On décale les nouvelles d'un cran vers le haut pour ne pas les
            // empiler sur celles déjà posées à la main.
            const dejaPosees = this.dossier.emplacements.filter(e => e.type === 'SIGNATURE').length;
            if (dejaPosees) nouvelles.forEach(e => e.y = Math.max(0.02, e.y - 0.12));
            this.dossier.emplacements.push(...nouvelles);
        }

        // Paraphes : un gabarit par parapheur, et rien de plus.
        const attendus = this.listeParapheurs;
        const gabarits = this.dossier.emplacements.filter(e => e.type === 'PARAPHE');
        const ayantGabarit = new Set(gabarits.map(e => e.signataire));

        if (!this.dossier.avecParaphe) {
            this.dossier.emplacements = this.dossier.emplacements.filter(e => e.type !== 'PARAPHE');
        } else {
            attendus.forEach((s, i) => {
                if (ayantGabarit.has(s.id)) return;
                this.dossier.emplacements.push(emplacementParapheParDefaut(s, gabarits.length + i));
            });
            const valides = new Set(attendus.map(s => s.id));
            this.dossier.emplacements = this.dossier.emplacements
                .filter(e => e.type !== 'PARAPHE' || valides.has(e.signataire));
        }

        // Les places sortent d'un calcul géométrique qui ignore le contenu de
        // la page. On les déplace ensuite vers un espace réellement vide.
        this.ajusterAuxZonesLibres();
    }

    /**
     * Déplace les places par défaut hors du texte.
     *
     * Volontairement lancé SANS attendre : la lecture du contenu prend un
     * instant, et l'étape doit s'afficher tout de suite. Les cadres se
     * repositionnent sous les yeux de l'émetteur, qui peut de toute façon
     * les déplacer à la main. Un échec laisse le placement géométrique en
     * place — mieux vaut une place mal posée que pas de place du tout.
     */
    private async ajusterAuxZonesLibres(): Promise<void> {
        if (!this.pdfSource || this.zonesAnalysees) return;
        this.zonesAnalysees = true;

        try {
            const pdf = await ouvrirPourAnalyse(this.pdfSource);

            // ── Signatures : au plus bas de leur page, sous le contenu ──
            const signatures = this.dossier.emplacements.filter(e => e.type === 'SIGNATURE');
            if (signatures.length) {
                const parPage = new Map<number, typeof signatures>();
                signatures.forEach(e => {
                    const liste = parPage.get(e.page) || [];
                    liste.push(e);
                    parPage.set(e.page, liste);
                });

                for (const [numero, places] of parPage) {
                    const occ = await occupationPage(pdf, numero);
                    if (!occ) continue;
                    // Même hauteur pour toutes : des cartouches en escalier
                    // seraient illisibles.
                    const hauteur = Math.max(...places.map(p => p.hauteur));
                    const colonnes = places.map(p => ({x: p.x, largeur: p.largeur}));
                    const y = ySignature(occ, colonnes, hauteur);
                    if (y === null) continue;
                    places.forEach(p => p.y = y);
                }
            }

            // ── Paraphes : un coin de marge libre sur le plus de pages ──
            const paraphes = this.dossier.emplacements.filter(e => e.type === 'PARAPHE');
            if (paraphes.length) {
                const pages = pagesEchantillon(pagesAParapher(this.dossier));
                const occupations: Occupation[] = [];
                for (const numero of pages) {
                    const occ = await occupationPage(pdf, numero);
                    if (occ) occupations.push(occ);
                }

                const largeur = Math.max(...paraphes.map(p => p.largeur));
                const hauteur = Math.max(...paraphes.map(p => p.hauteur));
                const coin = coinParaphe(occupations, largeur, hauteur);

                if (coin) {
                    // Les parapheurs s'alignent depuis ce coin, sans se toucher.
                    const versLaGauche = coin.x > 0.5;
                    paraphes.forEach((p, i) => {
                        const decalage = i * (largeur + 0.012);
                        p.x = versLaGauche
                            ? Math.max(0.02, coin.x - decalage)
                            : Math.min(1 - largeur - 0.02, coin.x + decalage);
                        p.y = coin.y;
                    });
                }
            }

        } catch (err) {
            console.log('zones libres ==> analyse impossible', err);
        }
    }

    /** Ramène toutes les places au placement par défaut. */
    reinitialiserPlaces(): void {
        // Replacer, c'est annuler la vérification : ce n'est plus la même
        // disposition que celle qui a été regardée.
        this.placementsVerifies = false;
        this.dossier.emplacements = [];
        // Réinitialiser, c'est aussi redemander l'évitement du texte : sans
        // cela, le bouton rendrait des places posées à l'aveugle.
        this.zonesAnalysees = false;
        this.preparerEmplacements();
    }

    // ══ Navigation ════════════════════════════════════════════════════════

    get titreEtape(): string {
        switch (this.etape) {
            case 1: return 'Version finale';
            case 2: return 'Signataires';
            case 3: return 'Paraphe';
            default: return 'Emplacements des signatures';
        }
    }

    async suivant(): Promise<void> {
        this.erreur = '';

        if (this.etape === 1) {
            if (!(await this.obtenirPdf())) return;
            this.dossier.documentNom = this.nomPdf();
            this.dossier.nombrePages = await this.compterPages();
            this.etape = 2;
            return;
        }

        if (this.etape === 2) {
            if (!this.signatairesEffectifs) {
                this.erreur = 'Désignez au moins un signataire.';
                return;
            }
            this.etape = 3;
            return;
        }

        if (this.etape === 3) {
            this.recalculerPagesParaphe();
            if (this.dossier.avecParaphe && !this.nombrePagesParaphees) {
                this.erreur = 'Aucune page retenue pour le paraphe.';
                return;
            }
            this.preparerEmplacements();
            this.etape = 4;
        }
    }

    precedent(): void {
        this.erreur = '';
        if (this.etape > 1) this.etape--;
    }

    private nomPdf(): string {
        const brut = this.versionChoisie?.fichier?.nom || 'document';
        const point = brut.lastIndexOf('.');
        return (point > 0 ? brut.slice(0, point) : brut) + '.pdf';
    }

    /** Nombre de pages du PDF, lu une fois pour toutes. */
    private async compterPages(): Promise<number> {
        if (!this.pdfSource) return 0;
        try {
            const {PDFDocument} = await import('pdf-lib');
            const pdf = await PDFDocument.load(this.pdfSource.slice(), {ignoreEncryption: true});
            return pdf.getPageCount();
        } catch {
            return 0;
        }
    }

    // ══ Validation ════════════════════════════════════════════════════════

    /**
     * Produit le PDF avec ses places réservées, le publie dans le fil, puis
     * clôture l'imputation.
     *
     * L'ordre compte : si la publication échoue, l'imputation n'est PAS
     * clôturée — mieux vaut un dossier encore ouvert qu'un dossier clos dont
     * le document à signer n'est arrivé nulle part.
     */
    async valider(): Promise<void> {
        if (!this.pdfSource || !this.imputation) return;
        this.erreur = '';
        this.enCours = true;

        try {
            this.travail = 'Préparation du document à signer…';
            const octets = await produirePdfSigne(this.pdfSource.slice(), this.dossier);

            this.travail = 'Publication dans la conversation…';
            const piece = await this.publier(octets);

            this.travail = 'Enregistrement du circuit de signature…';
            await this.enregistrerCircuit(piece);

            this.travail = "Clôture de l'imputation…";
            await this.cloturer();

            this.toast.success(
                'Document mis à la signature et imputation clôturée.', 'Succès'
            );
            this.cloture.emit();
            this.modalOpen.emit(false);

        } catch (err: any) {
            this.erreur = err?.message || "L'opération n'a pas pu être menée à son terme.";
        } finally {
            this.enCours = false;
            this.travail = '';
        }
    }

    private async publier(octets: Uint8Array): Promise<string> {
        const noms = this.dossier.signataires
            .filter(s => s.role !== 'VISA')
            .map(s => s.nom)
            .join(', ');

        const texte = 'Version finale mise à la signature : ' + this.dossier.documentNom + '.'
            + (noms ? ' Signataires : ' + noms + '.' : '')
            + (this.dossier.avecParaphe
                ? ' Paraphe demandé sur ' + this.nombrePagesParaphees + ' page(s).'
                : '');

        const form = new FormData();
        form.append('imputation', this.imputation!.uid);
        form.append('contenu', texte);
        // Mème marqueur que les gestes qui suivront : toute la série du
        // circuit porte le mème type, mème si celui-ci part avant la clôture.
        form.append('type', 'SIGNATURE');
        // Le tampon est copié : `Blob` conserve une vue sur la mémoire, et
        // `pdf.save()` rend un tableau qui peut être réutilisé ensuite.
        const copie = new Uint8Array(octets);
        form.append('fichiers', new Blob([copie], {type: 'application/pdf'}), this.dossier.documentNom);

        const res: any = await this.httService
            .postDataMultipart(IMPUTATION_MESSAGE_URL, form, this.users?.access_token || '')
            .toPromise();

        if (!(res?.body?.status || res?.body?.success)) {
            throw new Error(res?.body?.message || "Le document n'a pas pu être publié dans le fil.");
        }

        // La pièce qui vient de naître est l'ancre du circuit côté serveur.
        console.log('imputations/message ==> reponse', res?.body?.data);
        return uidPieceDepuisReponse(res);
    }

    /**
     * Enregistre le circuit sur le serveur.
     *
     * Deux appels, parce que le back tient les signataires et les parapheurs
     * séparément. L'échec n'interrompt PAS la clôture : le dossier voyage
     * aussi dans le PDF, donc le circuit reste praticable même si cet
     * enregistrement a manqué. Il est simplement signalé.
     */
    private async enregistrerCircuit(piece: string): Promise<void> {
        if (!piece) {
            console.log('circuit ==> piece_jointe introuvable dans la reponse du message');
            this.toast.warning(
                "Le document est publié, mais le serveur n'a pas renvoyé la pièce : "
                + 'le circuit reste porté par le PDF seul.',
                'Circuit non enregistré'
            );
            return;
        }

        this.dossier.piece = piece;
        const jeton = this.users?.access_token || '';

        try {
            const res: any = await this.httService
                .postData(SIGNATAIRES_PIECE_URL,
                    payloadSignataires(this.dossier, piece, ACTION_AJOUT), jeton)
                .toPromise();
            console.log('imputations/signataire ==> reponse', res?.body);
            if (!reponseOk(res)) {
                throw new Error(res?.body?.message || 'Refus du serveur.');
            }
            this.reporterUids(uidsLignesDepuisReponse(res), 'SIGNATURE');

            if (lignesParapheurs(this.dossier).length) {
                const resP: any = await this.httService
                    .postData(PARAPHEURS_PIECE_URL,
                        payloadParapheurs(this.dossier, piece, ACTION_AJOUT), jeton)
                    .toPromise();
                console.log('imputations/parapheur ==> reponse', resP?.body);
                if (!reponseOk(resP)) {
                    throw new Error(resP?.body?.message || 'Refus du serveur.');
                }
                this.reporterUids(uidsLignesDepuisReponse(resP), 'PARAPHE');
            }

        } catch (err: any) {
            console.log('circuit ==> erreur', err);
            this.toast.warning(
                "Le document est publié, mais l'enregistrement du circuit a échoué : "
                + (err?.message || '') + ' Les signatures restent possibles.',
                'Circuit non enregistré'
            );
        }
    }

    /**
     * Range les uid rendus par le serveur en face des lignes, dans l'ordre
     * d'envoi — c'est le seul appariement dont on dispose, le serveur ne
     * renvoyant pas l'identifiant local.
     */
    private reporterUids(uids: string[], type: 'SIGNATURE' | 'PARAPHE'): void {
        if (!uids.length) return;
        const concernees = type === 'SIGNATURE'
            ? this.dossier.signataires.filter(s => s.role !== 'PARAPHEUR')
            : this.dossier.signataires.filter(s => s.role === 'SIGNATAIRE' || s.role === 'PARAPHEUR');

        concernees.forEach((ligne, i) => {
            if (!uids[i]) return;
            if (type === 'SIGNATURE') ligne.uidServeur = uids[i];
            else ligne.uidServeurParaphe = uids[i];
        });
    }

    /**
     * Clôture sans circuit de signature.
     *
     * Toutes les imputations ne débouchent pas sur un document à signer : une
     * demande d'information se clôt sur une réponse, rien de plus. Sans cette
     * sortie, l'assistant interdirait de clôturer un dossier dépourvu de
     * pièce signable.
     */
    async cloturerSansSignature(): Promise<void> {
        if (!this.imputation) return;
        this.erreur = '';
        this.enCours = true;
        this.travail = "Clôture de l'imputation…";

        try {
            await this.cloturer(this.commentaireCloture.trim());
            this.toast.success('Imputation clôturée.', 'Succès');
            this.cloture.emit();
            this.modalOpen.emit(false);
        } catch (err: any) {
            this.erreur = err?.message || "La clôture n'a pas pu être enregistrée.";
        } finally {
            this.enCours = false;
            this.travail = '';
        }
    }

    private async cloturer(commentaire?: string): Promise<void> {
        const res: any = await this.httService.postData(IMPUTATION_CLOTURE_URL, {
            imputation: this.imputation!.uid,
            commentaire: commentaire
                || 'Clôture avec mise à la signature de ' + this.dossier.documentNom + '.',
        }, this.users?.access_token || '').toPromise();

        if (!(res?.body?.status || res?.body?.success)) {
            throw new Error(res?.body?.message
                || "Le document a été publié, mais la clôture a échoué. Reprenez-la depuis la conversation.");
        }
    }
}
