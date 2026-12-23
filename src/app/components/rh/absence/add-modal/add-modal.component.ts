import {Component, EventEmitter, HostListener, Input, Output, SimpleChanges} from '@angular/core';
import {
    AbstractControl,
    FormControl,
    FormGroup,
    FormsModule,
    ReactiveFormsModule,
    ValidationErrors,
    Validators
} from "@angular/forms";
import {CommonModule} from "@angular/common";
import {environment} from "../../../../../environments/environment";
import {Authorization} from "../../../../protect/authorization.service";
import {HttpService} from "../../../../core/http.service";
import Swal from "sweetalert2";
import {NzSwitchModule} from "ng-zorro-antd/switch";
import {Select2Module} from "ng-select2-component";
import {NzDatePickerModule} from "ng-zorro-antd/date-picker";
import moment from "moment";
import {Select2OverlayWidthDirective} from "../../../../shared/directives/select2-overlay-width.directive";

@Component({
    selector: 'app-add-modal',
    // Les select2 sont en `[overlay]="true"` : la liste flotte au-dessus du popup
    // au lieu de pousser le contenu, donc plus d'ascenseur pour voir les options.
    // D'où la directive de re-mesure de largeur (cf. règle projet sur les select2).
    imports: [CommonModule, FormsModule, ReactiveFormsModule, NzSwitchModule,
        Select2Module, NzDatePickerModule, Select2OverlayWidthDirective],
    templateUrl: './add-modal.component.html',
    styleUrl: './add-modal.component.scss',
})
export class AddModalComponent {
    @Output() modalOpen = new EventEmitter<boolean>();
    @Input() dataLigne: any;

    // `date_fin` et `date_reprise` ne sont plus saisies : elles viennent de
    // `auth/:calcul-date-fin-conge` (durée du type d'absence + jours ouvrés ou non).
    // `jour_ouvrable` ne part pas au serveur : il ne sert qu'au calcul.
    public validationForm = new FormGroup({
        agent_en_absence: new FormControl('', Validators.required),
        remplacant_absence: new FormControl('', Validators.required),
        type_absence: new FormControl('', Validators.required),
        motif_absence: new FormControl('', Validators.required),
        date_debut: new FormControl('', Validators.required),
        date_fin: new FormControl(''),
        date_reprise: new FormControl(''),
        // Année du droit à congé : choisie dans un sélecteur d'année (aucune limite
        // en arrière, les congés en retard pouvant remonter loin). Tenue comme une
        // Date par le picker, convertie en 'YYYY' pour l'API (`annee_conge`).
        annee_absence: new FormControl<any>(moment().startOf('year').toDate(), Validators.required),
        jour_ouvrable: new FormControl<boolean>(true),
        idautorisation_absence: new FormControl('',),
    }, {validators: this.dateRangeValidator})
    // Le formulaire est coupé en deux pour tenir dans la hauteur du popup sans ascenseur.
    // Étape 1 : la demande (qui, pourquoi, quel type). Étape 2 : l'année et les dates.
    etape: 1 | 2 = 1;
    private readonly champsEtape1 = ['motif_absence', 'agent_en_absence', 'remplacant_absence', 'type_absence'];

    // Aucune borne en arrière : un congé en retard peut remonter à n'importe quel
    // exercice. Seul le futur lointain est fermé.
    private static readonly ANNEES_EN_AVANT = 1;

    disabledAnnee = (current: Date): boolean => {
        return !!current && current.getFullYear() > moment().year() + AddModalComponent.ANNEES_EN_AVANT;
    };

    errorTexte: string = '';
    dataAgentAbsent: any = [];
    dataRemplace: any = [];
    dataTypeAbsence: any = [];
    private agentAbsentId: any = '';

    // Calcul des dates de fin / de reprise
    calculLoading: boolean = false;
    calculErreur: string = '';
    calculInfo: string = '';
    // Rappel de ce que le serveur a appliqué : « 30 jours ouvrés »
    calculResume: string = '';
    // Vrai quand la date de reprise a été déduite ici et non renvoyée par le serveur.
    repriseEstimee: boolean = false;
    private calculJeton: number = 0;
    // Vrai pendant l'hydratation en modification : empêche le calcul d'écraser
    // les dates déjà enregistrées avec un recalcul théorique.
    private hydratation: boolean = false;

    // Date minimale sélectionnable : aujourd'hui (pas de dates antérieures)
    minDate: Date = moment().startOf('day').toDate();

    // La date de fin ne peut être antérieure ni à aujourd'hui ni à la date de début
    get minDateFin(): Date {
        const debut = this.validationForm.value.date_debut;
        const d = debut ? new Date(debut) : this.minDate;
        return d > this.minDate ? d : this.minDate;
    }

    // Désactive toutes les dates antérieures à aujourd'hui (date de début)
    disabledDateDebut = (current: Date): boolean => {
        return !!current && current < this.minDate;
    };

    // Désactive les dates antérieures à aujourd'hui ou à la date de début (date de fin)
    disabledDateFin = (current: Date): boolean => {
        return !!current && current < this.minDateFin;
    };

    @HostListener('document:keydown.escape', ['$event'])
    handleEscKey() {
        this.closeModal();
    }

    isloading: boolean = false;
    loadingRemplace: boolean = false;
    users: any = [];


    constructor(private autor: Authorization, private httService: HttpService) {
        this.users = this.autor.getInfosUsers();
        this.viewCompte(this.users?.datasociete?.uid, '');
        this.showTypeAbsence(this.users?.datasociete?.uid);

        // Les cinq champs dont dépend le calcul de la date de fin.
        ['type_absence', 'date_debut', 'agent_en_absence', 'jour_ouvrable', 'annee_absence'].forEach((nom) => {
            this.validationForm.get(nom)?.valueChanges.subscribe(() => this.calculerDates());
        });
    }

    ngOnChanges(changes: SimpleChanges) {
        if (changes['dataLigne'] && changes['dataLigne']?.currentValue) {
            const row = changes['dataLigne'].currentValue;
            console.log("Update user ", row)

            // Les valeurs de la liste sont des libellés / dates formatées : on remappe
            // vers les identifiants (uid) attendus par les select2 et les dates parsables.
            const agentAbsentId = row?.idagent_en_absence
                || row?.data_agent_absence?.uid || row?.data_agent_absence?.id || '';
            const remplacantId = row?.idagent_remplacant || row?.idremplacant_absence
                || row?.data_remplacant_absence?.uid || row?.data_remplacant_absence?.id || '';
            const typeId = row?.idtype_absence
                || row?.datatype_absence?.uid || row?.datatype_absence?.id || '';

            this.agentAbsentId = agentAbsentId;
            setTimeout(()=>{
                // Les dates enregistrées font foi : on bloque le recalcul le temps du patch.
                this.hydratation = true;
                this.validationForm.patchValue({
                    agent_en_absence: agentAbsentId,
                    remplacant_absence: remplacantId,
                    type_absence: typeId,
                    motif_absence: row?.motif_absence || '',
                    date_debut: this.toDate(row?.date_debut),
                    date_fin: this.toDate(row?.date_fin),
                    date_reprise: this.toDate(row?.date_reprise),
                    annee_absence: this.anneeHydratee(row),
                    idautorisation_absence: row?.idautorisation_absence || row?.uid || row?.id || '',
                });
                this.hydratation = false;

            },1000)

            // Le select remplaçant doit contenir des options (agent absent exclu)
            this.buildRemplacants();
        }
    }

    private toDate(value: any): any {
        if (!value) return '';
        // La liste reformate les dates en 'DD-MM-YYYY' ; on gère aussi l'ISO par sécurité.
        let m = moment(value, 'DD-MM-YYYY', true);
        if (!m.isValid()) m = moment(value);
        return m.isValid() ? m.toDate() : '';
    }

    /**
     * Année d'une absence existante, rendue au picker sous forme de Date.
     * À défaut d'`annee_absence`, on retombe sur l'année de la date de début.
     */
    private anneeHydratee(row: any): Date {
        const annee = row?.annee_absence ? `${row.annee_absence}` : '';
        if (annee) {
            const m = moment(annee, 'YYYY', true);
            if (m.isValid()) return m.startOf('year').toDate();
        }
        const debut = this.toDate(row?.date_debut);
        return debut ? moment(debut).startOf('year').toDate() : moment().startOf('year').toDate();
    }

    /** L'API attend l'année en texte ('2026'), le formulaire la tient en Date. */
    private anneeTexte(valeur: any): string {
        if (!valeur) return '';
        const m = moment(valeur);
        return m.isValid() ? m.format('YYYY') : `${valeur}`;
    }

    private buildRemplacants() {
        this.dataRemplace = this.dataAgentAbsent.filter((d: any) => d.value != this.agentAbsentId);
    }

    /**
     * Lendemain de la date de fin, week-end sauté si le décompte est en jours ouvrés.
     * Faute de calendrier des jours fériés côté navigateur, c'est une estimation :
     * à remplacer dès que `calcul-date-fin-conge` renverra `date_reprise`.
     */
    private reprisePresumee(fin: any, joursOuvres: boolean): Date {
        const d = moment(fin).add(1, 'day');
        if (joursOuvres) {
            while (d.day() === 0 || d.day() === 6) d.add(1, 'day');
        }
        return d.toDate();
    }

    /** Première valeur non vide parmi plusieurs noms de champ possibles. */
    private lire(source: any, cles: string[]): any {
        if (!source) return '';
        for (const cle of cles) {
            const v = source[cle];
            if (v !== undefined && v !== null && `${v}`.trim() !== '') return v;
        }
        return '';
    }

    /**
     * Demande au serveur la date de fin et la date de reprise.
     * Déclenché par le type d'absence, la date de début, l'agent et la bascule
     * « jours ouvrés ». Sans type ni date de début, les deux dates sont vidées.
     */
    calculerDates() {
        if (this.hydratation) return;

        const v: any = this.validationForm.value;
        const type = v.type_absence;
        const debut = v.date_debut;

        if (!type || !debut) {
            this.calculErreur = '';
            this.calculResume = '';
            this.repriseEstimee = false;
            this.calculLoading = false;
            this.calculJeton++; // une réponse encore en vol ne doit plus rien écrire
            this.validationForm.patchValue({date_fin: '', date_reprise: ''}, {emitEvent: false});
            // Dire ce qui manque : sinon deux champs vides sans explication.
            this.calculInfo = !type && !debut
                ? "Choisissez le type d'absence et la date de début pour obtenir les dates."
                : (!type ? "Choisissez le type d'absence pour obtenir les dates."
                         : "Validez la date de début (calendrier ou touche Entrée) pour obtenir les dates.");
            return;
        }

        const jeton = ++this.calculJeton;
        this.calculLoading = true;
        this.calculErreur = '';
        this.calculInfo = '';
        this.calculResume = '';

        const params = [
            `uidtype_absence=${encodeURIComponent(type)}`,
            `date_debut=${moment(debut).format('YYYY-MM-DD')}`,
            `jour_ouvrable=${v.jour_ouvrable ? 'true' : 'false'}`,
            `annee_conge=${encodeURIComponent(this.anneeTexte(v.annee_absence))}`,
            `uiduser=${encodeURIComponent(v.agent_en_absence || '')}`,
        ].join('&');

        const url = `${environment.api_url}auth/:calcul-date-fin-conge?${params}`;
        console.log("calcul-date-fin-conge ==> appel", url);

        this.httService.getData(url, false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                console.log("calcul-date-fin-conge ==> reponse", res?.body);
                // Réponse d'une saisie déjà remplacée : on la jette.
                if (jeton !== this.calculJeton) return;
                this.calculLoading = false;

                const corps = res?.body || {};
                const brut = corps?.data ?? corps;
                const bloc = Array.isArray(brut) ? (brut[0] || {}) : (brut || {});
                // Les dates sont à la racine ; `data` est gardé par précaution.
                const source: any = {...corps, ...bloc};

                this.calculResume = '';
                this.repriseEstimee = false;

                // Le serveur dit explicitement quand le calcul n'aboutit pas.
                if (source.valid === false) {
                    this.validationForm.patchValue({date_fin: '', date_reprise: ''}, {emitEvent: false});
                    this.calculErreur = source?.message || source?.erreur
                        || "Ce type d'absence ne permet pas de calculer une date de fin (solde épuisé ?).";
                    return;
                }

                const fin = this.toDate(this.lire(source, ['date_fin', 'datefin', 'date_fin_conge', 'dateFin']));

                // `calcul-date-fin-conge` ne renvoie pas la date de reprise : on la déduit
                // du lendemain de la date de fin, en sautant le week-end si le décompte
                // est en jours ouvrés. Les JOURS FÉRIÉS ne sont pas connus ici — tant que
                // le serveur ne renvoie pas `date_reprise`, la valeur reste une estimation.
                let reprise = this.toDate(this.lire(source, ['date_reprise', 'datereprise', 'date_de_reprise', 'dateReprise']));
                if (!reprise && fin) {
                    const ouvres = `${source.mode_calcul || ''}`.toLowerCase().includes('ouvr')
                        || (!source.mode_calcul && !!v.jour_ouvrable);
                    reprise = this.reprisePresumee(fin, ouvres);
                    this.repriseEstimee = true;
                }

                // `annee_absence` n'est plus touchée ici : c'est le choix de l'utilisateur.
                this.validationForm.patchValue({
                    date_fin: fin || '',
                    date_reprise: reprise || '',
                }, {emitEvent: false});

                const duree = this.lire(source, ['duree_appliquee', 'duree', 'nb_jours']);
                const mode = this.lire(source, ['mode_calcul']);
                if (fin && duree) {
                    this.calculResume = `${duree} ${mode ? `${mode}`.toLowerCase() : 'jour(s)'} appliqué(s).`;
                }

                if (!fin && !reprise) {
                    this.calculErreur = source?.message || "Impossible de calculer la date de fin pour ce type d'absence.";
                }
            })
            .catch((err) => {
                console.log("calcul-date-fin-conge ==> erreur", err);
                if (jeton !== this.calculJeton) return;
                this.calculLoading = false;
                this.calculErreur = err?.error?.err?.message || "Le calcul de la date de fin a échoué.";
            });
    }

    /** Vrai quand les trois champs de la première étape sont renseignés. */
    get etape1Valide(): boolean {
        return this.champsEtape1.every((nom) => !!this.validationForm.get(nom)?.valid);
    }

    allerEtape2() {
        if (!this.etape1Valide) {
            // Ne marquer que l'étape affichée : signaler des champs non encore vus serait absurde.
            this.champsEtape1.forEach((nom) => this.validationForm.get(nom)?.markAsTouched());
            return;
        }
        this.errorTexte = '';
        this.etape = 2;
    }

    retourEtape1() {
        this.etape = 1;
    }

    submitForm() {
        // La touche Entrée depuis l'étape 1 fait avancer, elle n'enregistre pas.
        if (this.etape === 1) {
            this.allerEtape2();
            return;
        }

        this.errorTexte = '';
        this.validationForm.markAllAsTouched();
        if (!this.validationForm.valid) {
            // Un champ manquant peut être resté à l'étape 1 : y ramener plutôt
            // qu'afficher un bouton inopérant.
            if (!this.etape1Valide) this.etape = 1;
            return;
        }

        this.isloading = true;
        const v: any = this.validationForm.value;
        // Payload construit à la main : `jour_ouvrable` ne sert qu'au calcul local
        // et n'est pas attendu par `save-autorisation-absence`.
        let payload = {
            "action": v.idautorisation_absence ? 2 : 1,
            "idsociete": this.users?.datasociete?.uid,
            "idautorisation_absence": v.idautorisation_absence || '',
            "agent_en_absence": v.agent_en_absence,
            "remplacant_absence": v.remplacant_absence,
            "type_absence": v.type_absence,
            "motif_absence": v.motif_absence,
            "date_debut": moment(v.date_debut).format('YYYY-MM-DD'),
            // date_fin et date_reprise viennent du calcul serveur et sont facultatives
            "date_fin": v.date_fin ? moment(v.date_fin).format('YYYY-MM-DD') : '',
            "date_reprise": v.date_reprise ? moment(v.date_reprise).format('YYYY-MM-DD') : '',
            "annee_absence": this.anneeTexte(v.annee_absence) || (v.date_debut ? moment(v.date_debut).format('YYYY') : ''),
        }

        console.log("payload ===", payload)
        this.httService.postData(`${environment.api_url}auth/:save-autorisation-absence`, payload, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                if (res.body.status) {
                    this.closeModal(true);
                    Swal.fire({
                        title: res?.body?.message,
                        icon: 'success',
                        confirmButtonText: 'OK'
                    })
                }
            })
            .catch((err) => {
                this.isloading = false;
                console.log("err", err)
                this.isloading = false;
                this.errorTexte = err?.error?.err?.message || "Une erreur est survenue !"
                this.isloading = false;
            });
    }

    closeModal(e?: boolean) {
        this.modalOpen.emit(e || false);
    }

    dateRangeValidator(control: AbstractControl): ValidationErrors | null {
        const debut = control.get('date_debut')?.value;
        const fin = control.get('date_fin')?.value;

        if (debut && fin && new Date(debut) > new Date(fin)) {
            return { dateInvalide: true };
        }
        return null;
    }

    viewCompte(idsociete: string = '', idpersonnel: string = '') {
        this.isloading = true;
        this.dataAgentAbsent = []
        this.httService.getData(`${environment.api_url}auth/:liste-des-comptes?idsociete=${idsociete}&idpersonnel=${idpersonnel}`, false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                console.log("Liste des comptes ===", res.body)
                if (res.body.status || res.body.success) {

                    this.dataAgentAbsent = res.body.data.map((e: any) => ({
                        label: `${e.datapersonnel?.nom || ''} ${e.datapersonnel?.prenom || ''}`.trim(),
                        value: e.uid || e.id,
                    }));

                    // En édition, les comptes arrivent après ngOnChanges : on (re)construit
                    // la liste des remplaçants une fois les options disponibles.
                    this.buildRemplacants();

                    console.log("this.filteredData ===", this.dataAgentAbsent)

                }
            })
            .catch((err) => {
                this.isloading = false;
            });

    }

    showTypeAbsence(idsociete: string = '') {
        this.isloading = true;
        this.dataTypeAbsence = []
        this.httService.getData(`${environment.api_url}auth/:save-type-absence?idsociete=${idsociete}`, false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                console.log("Type d'absence ===", res.body.data)
                if (res.body.status) {

                    this.dataTypeAbsence = res.body.data.map((e: any) => {
                        return {
                            label: e.lib_type_absence,
                            value: e.uid || e.id,
                        }
                    });

                    console.log("this.filteredData ===", this.dataTypeAbsence)

                }
            })
            .catch((err) => {
                this.isloading = false;
            });

    }

    selectInterim(event: any) {
        // Sélection initiale (hydratation en édition) : ne pas vider le remplaçant.
        if (event?.value && event.value === this.agentAbsentId) {
            this.buildRemplacants();
            return;
        }
        this.agentAbsentId = event?.value || '';
        this.validationForm.get('remplacant_absence')?.setValue('');
        this.validationForm.get('remplacant_absence')?.markAsUntouched();
        this.buildRemplacants();
    }
}
