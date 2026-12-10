import {CommonModule} from '@angular/common';
import {Component, EventEmitter, HostListener, Input, OnInit, Output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ToastrService} from 'ngx-toastr';

import {Authorization} from '../../../../../protect/authorization.service';
import {HttpService} from '../../../../../core/http.service';
import {Imputation, ImputationFichier, IMPUTATION_MESSAGE_URL} from '../../../imputation/imputation-api';
import {SignatureAtelierComponent} from '../signature-atelier/signature-atelier.component';
import {SignaturePadComponent} from '../signature-pad/signature-pad.component';
import {
    avancement, circuitTermine, couleurSignataire, DossierSignature,
    EmplacementSignature, initialesDe, LigneSignataire, pagesAParapher, parapheurs,
} from '../../signature-api';
import {apposerPour, lireDossier} from '../../signature-pdf';

/** Où le spécimen de l'utilisateur est gardé en attendant l'API dédiée. */
const CLE_SPECIMEN = 'awp_specimen_signature';
const CLE_SPECIMEN_PARAPHE = 'awp_specimen_paraphe';

/**
 * Écran du signataire : le document à gauche, ce qu'on attend de lui à droite.
 *
 * Il s'ouvre sur une pièce PDF du fil porteuse d'un dossier de signature. Le
 * dossier est lu dans les métadonnées du document — tant que le serveur ne le
 * stocke pas, c'est le PDF lui-même qui transporte le circuit.
 *
 * ── AUCUN CONTRÔLE DE TOUR ────────────────────────────────────────────────
 * Règle posée pour cette étape : le document est **ouvert à tout le monde**.
 * Le rang et l'ordre sont affichés à titre indicatif, jamais opposés. Quand
 * quelqu'un remplit une place qui n'est pas la sienne, l'écran le dit
 * clairement plutôt que de l'interdire — une signature anonyme serait bien
 * pire qu'une signature assumée.
 */
@Component({
    selector: 'app-signer-document-modal',
    imports: [CommonModule, FormsModule, SignatureAtelierComponent, SignaturePadComponent],
    templateUrl: './signer-document-modal.component.html',
    styleUrl: './signer-document-modal.component.scss',
})
export class SignerDocumentModalComponent implements OnInit {

    @Input() imputation: Imputation | null = null;
    @Input() fichier: ImputationFichier | null = null;

    @Output() modalOpen = new EventEmitter<boolean>();
    /** Un geste a été publié : le fil doit se recharger. */
    @Output() signe = new EventEmitter<void>();

    private users: any = null;

    chargement = true;
    erreur = '';
    enCours = false;
    travail = '';

    /** Octets du document tel qu'il circule, places réservées comprises. */
    octets: Uint8Array | null = null;
    dossier: DossierSignature | null = null;

    /** Ligne du circuit correspondant au compte connecté, si elle existe. */
    maLigne: LigneSignataire | null = null;

    /** Pad ouvert : pour quelle ligne, et pour quel type de geste. */
    pad: { ligne: LigneSignataire; type: 'SIGNATURE' | 'PARAPHE' } | null = null;

    /** Refus en cours de saisie. */
    refusOuvert = false;
    motifRefus = '';

    constructor(
        private autor: Authorization,
        private httService: HttpService,
        private toast: ToastrService,
    ) {
    }

    ngOnInit(): void {
        this.users = this.autor.getInfosUsers();
        this.charger();
    }

    @HostListener('document:keydown.escape')
    surEchap(): void {
        if (this.pad) {
            this.pad = null;
            return;
        }
        this.fermer();
    }

    fermer(): void {
        if (this.enCours) return;
        this.modalOpen.emit(false);
    }

    // ── Chargement ────────────────────────────────────────────────────────
    private async charger(): Promise<void> {
        if (!this.fichier?.url) {
            this.erreur = 'Document introuvable.';
            this.chargement = false;
            return;
        }

        try {
            const reponse = await fetch(this.fichier.url);
            if (!reponse.ok) throw new Error('telechargement');
            this.octets = new Uint8Array(await reponse.arrayBuffer());

            const dossier = await lireDossier(this.octets.slice());
            if (!dossier) {
                this.erreur = "Ce document ne porte pas de circuit de signature. "
                    + "Clôturez l'imputation depuis la liste pour le mettre à la signature.";
                this.chargement = false;
                return;
            }

            this.dossier = dossier;
            this.maLigne = dossier.signataires
                .find(s => s.compte === this.users?.uid) || null;

        } catch {
            this.erreur = "Ce document n'a pas pu être ouvert.";
        } finally {
            this.chargement = false;
        }
    }

    // ── Lecture du dossier ────────────────────────────────────────────────
    get signataires(): LigneSignataire[] {
        return this.dossier?.signataires || [];
    }

    couleur(ligne: LigneSignataire): string {
        return couleurSignataire(ligne.rang);
    }

    initiales(ligne: LigneSignataire): string {
        return initialesDe(ligne.nom);
    }

    get resume(): { faits: number; total: number } {
        return this.dossier ? avancement(this.dossier) : {faits: 0, total: 0};
    }

    get termine(): boolean {
        return !!this.dossier && circuitTermine(this.dossier);
    }

    get nombrePagesParaphees(): number {
        return this.dossier ? pagesAParapher(this.dossier).length : 0;
    }

    /** Doit encore parapher ? */
    doitParapher(ligne: LigneSignataire): boolean {
        if (!this.dossier?.avecParaphe) return false;
        return parapheurs(this.dossier).some(s => s.id === ligne.id) && !ligne.traceParaphe;
    }

    /** Doit encore signer ? */
    doitSigner(ligne: LigneSignataire): boolean {
        return ligne.role === 'SIGNATAIRE' && !ligne.trace && ligne.statut !== 'REFUSE';
    }

    /** La ligne sur laquelle les boutons d'action portent. */
    get ligneActive(): LigneSignataire | null {
        if (this.maLigne) return this.maLigne;
        // Personne du circuit n'est connectée : on propose la première ligne
        // encore en attente, et l'écran prévient qu'on agit pour autrui.
        return this.signataires.find(s => this.doitSigner(s) || this.doitParapher(s)) || null;
    }

    get pourAutrui(): boolean {
        return !!this.ligneActive && !this.maLigne;
    }

    specimen(type: 'SIGNATURE' | 'PARAPHE'): string {
        try {
            return localStorage.getItem(
                type === 'PARAPHE' ? CLE_SPECIMEN_PARAPHE : CLE_SPECIMEN
            ) || '';
        } catch {
            return '';
        }
    }

    // ── Gestes ────────────────────────────────────────────────────────────
    ouvrirPad(ligne: LigneSignataire | null, type: 'SIGNATURE' | 'PARAPHE'): void {
        if (!ligne) return;
        this.erreur = '';
        this.pad = {ligne, type};
    }

    /** Clic sur une place dans le document : raccourci vers le bon geste. */
    surPlace(emplacement: EmplacementSignature): void {
        const ligne = this.signataires.find(s => s.id === emplacement.signataire);
        if (!ligne) return;
        this.ouvrirPad(ligne, emplacement.type);
    }

    async appliquer(resultat: { trace: string; enregistrerSpecimen: boolean }): Promise<void> {
        const demande = this.pad;
        this.pad = null;
        if (!demande || !this.dossier || !this.octets) return;

        if (resultat.enregistrerSpecimen) {
            try {
                localStorage.setItem(
                    demande.type === 'PARAPHE' ? CLE_SPECIMEN_PARAPHE : CLE_SPECIMEN,
                    resultat.trace
                );
            } catch {
                // Stockage indisponible : le tracé reste utilisable, seule la
                // mémorisation est perdue.
            }
        }

        const ligne = demande.ligne;
        const horodatage = this.maintenant();

        if (demande.type === 'PARAPHE') {
            ligne.traceParaphe = resultat.trace;
            if (ligne.statut === 'EN_ATTENTE') ligne.statut = 'PARAPHE';
        } else {
            ligne.trace = resultat.trace;
            ligne.statut = 'SIGNE';
        }
        ligne.dateAction = horodatage;

        await this.publierGeste(ligne, demande.type);
    }

    private maintenant(): string {
        const d = new Date();
        const deux = (n: number) => (n < 10 ? '0' : '') + n;
        return deux(d.getDate()) + '/' + deux(d.getMonth() + 1) + '/' + d.getFullYear()
            + ' à ' + deux(d.getHours()) + ':' + deux(d.getMinutes());
    }

    /**
     * Incruste le geste et republie le document dans le fil.
     *
     * Chaque geste produit une nouvelle pièce : le fil garde ainsi l'état du
     * document après chaque intervention, ce qui vaut trace tant que le
     * serveur ne tient pas de journal.
     */
    private async publierGeste(ligne: LigneSignataire, type: 'SIGNATURE' | 'PARAPHE'): Promise<void> {
        if (!this.dossier || !this.octets || !this.imputation) return;

        this.enCours = true;
        this.travail = type === 'PARAPHE'
            ? 'Apposition des paraphes sur ' + this.nombrePagesParaphees + ' page(s)…'
            : 'Apposition de la signature…';

        try {
            const produit = await apposerPour(this.octets.slice(), this.dossier, ligne.id);
            // Le document qui circule devient celui-ci : un geste suivant
            // partira de cette version, jamais de la précédente.
            this.octets = new Uint8Array(produit);

            this.travail = 'Publication dans la conversation…';
            const libelle = type === 'PARAPHE'
                ? ligne.nom + ' a paraphé ' + this.nombrePagesParaphees + ' page(s).'
                : ligne.nom + ' a signé le document.';

            await this.publier(libelle + (this.termine ? ' Circuit de signature terminé.' : ''));
            this.toast.success(libelle, 'Succès');
            this.signe.emit();

        } catch (err: any) {
            this.erreur = err?.message || "Le geste n'a pas pu être publié.";
            // L'incrustation n'a pas été enregistrée : on remet la ligne dans
            // son état précédent, sinon l'écran affirmerait un faux.
            if (type === 'PARAPHE') {
                ligne.traceParaphe = '';
            } else {
                ligne.trace = '';
                ligne.statut = 'EN_ATTENTE';
            }
            ligne.dateAction = '';
        } finally {
            this.enCours = false;
            this.travail = '';
        }
    }

    private async publier(texte: string): Promise<void> {
        const copie = new Uint8Array(this.octets!);
        const form = new FormData();
        form.append('imputation', this.imputation!.uid);
        form.append('contenu', texte);
        // Marqueur de message de service. L'imputation est CLÔTURÉE à ce
        // stade, et une conversation close n'accepte plus de message
        // ordinaire : c'est ce champ qui autorise le serveur à laisser passer
        // les gestes du circuit, sans pour autant rouvrir le dossier ni ses
        // actions de suivi. Contrat : signature-backend.txt, section 6.7.
        form.append('type', 'SIGNATURE');
        form.append('fichiers',
            new Blob([copie], {type: 'application/pdf'}),
            this.dossier!.documentNom || 'document-signe.pdf');

        const res: any = await this.httService
            .postDataMultipart(IMPUTATION_MESSAGE_URL, form, this.users?.access_token || '')
            .toPromise();

        if (!(res?.body?.status || res?.body?.success)) {
            throw new Error(res?.body?.message || "Le document n'a pas pu être publié dans le fil.");
        }
    }

    // ── Refus ─────────────────────────────────────────────────────────────
    async refuser(): Promise<void> {
        const ligne = this.ligneActive;
        if (!ligne || !this.motifRefus.trim()) {
            this.erreur = 'Indiquez le motif du refus.';
            return;
        }

        this.enCours = true;
        this.travail = 'Enregistrement du refus…';
        this.erreur = '';

        try {
            ligne.statut = 'REFUSE';
            ligne.motifRefus = this.motifRefus.trim();
            ligne.dateAction = this.maintenant();

            // Rien n'est incrusté : un refus ne laisse pas de trace sur la
            // page, il se dit dans le fil.
            await this.publier(
                ligne.nom + ' a refusé de signer : ' + ligne.motifRefus
            );
            this.toast.info('Refus enregistré et signalé dans la conversation.', 'Refus');
            this.refusOuvert = false;
            this.motifRefus = '';
            this.signe.emit();

        } catch (err: any) {
            ligne.statut = 'EN_ATTENTE';
            ligne.motifRefus = '';
            this.erreur = err?.message || "Le refus n'a pas pu être publié.";
        } finally {
            this.enCours = false;
            this.travail = '';
        }
    }

    // ── Téléchargement ────────────────────────────────────────────────────
    telecharger(): void {
        if (!this.octets) return;
        const copie = new Uint8Array(this.octets);
        const lien = document.createElement('a');
        lien.href = URL.createObjectURL(new Blob([copie], {type: 'application/pdf'}));
        lien.download = this.dossier?.documentNom || 'document.pdf';
        lien.click();
        setTimeout(() => URL.revokeObjectURL(lien.href), 4000);
    }
}
