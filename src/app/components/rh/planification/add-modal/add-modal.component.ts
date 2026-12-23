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
import moment from "moment";
import Swal from "sweetalert2";
import {NzSwitchModule} from "ng-zorro-antd/switch";
import {NzDatePickerModule} from "ng-zorro-antd/date-picker";
import {Select2Module} from "ng-select2-component";

import {environment} from "../../../../../environments/environment";
import {Authorization} from "../../../../protect/authorization.service";
import {HttpService} from "../../../../core/http.service";
import {Select2OverlayWidthDirective} from "../../../../shared/directives/select2-overlay-width.directive";

/**
 * ══ POPUP DE PLANIFICATION D'UNE ABSENCE ════════════════════════════════════
 *
 * Même présentation que le popup d'autorisation d'absence
 * (`rh/absence/add-modal`) : coque `fi-*` de /flash-infos, formulaire coupé en
 * deux étapes pour tenir dans la hauteur du popup sans ascenseur.
 *
 * Comme là-bas, la **date de fin n'est pas saisie** : elle vient de
 * `auth/:calcul-date-fin-conge`, qui applique la durée du type d'absence et le
 * mode de décompte (jours ouvrés ou calendaires).
 */
@Component({
    selector: 'app-planification-modal',
    // Les select2 sont en `[overlay]="true"` : la liste flotte au-dessus du popup
    // au lieu de pousser le contenu. D'où la directive de re-mesure de largeur.
    imports: [CommonModule, FormsModule, ReactiveFormsModule, NzSwitchModule,
        NzDatePickerModule, Select2Module, Select2OverlayWidthDirective],
    templateUrl: './add-modal.component.html',
    styleUrl: './add-modal.component.scss',
})
export class PlanificationModalComponent {

    @Output() modalOpen = new EventEmitter<boolean>();
    @Input() dataLigne: any;

    // `jour_ouvrable` ne part pas au serveur : il ne sert qu'au calcul.
    public validationForm = new FormGroup({
        agent_en_absence: new FormControl('', Validators.required),
        remplacant_absence: new FormControl('', Validators.required),
        type_absence: new FormControl('', Validators.required),
        date_start: new FormControl<any>('', Validators.required),
        date_end: new FormControl<any>('', Validators.required),
        // Année du droit à congé : tenue comme une Date par le picker,
        // envoyée en entier comme l'attend l'API (`absence_year_at`).
        absence_year_at: new FormControl<any>(moment().startOf('year').toDate(), Validators.required),
        jour_ouvrable: new FormControl<boolean>(true),
        // `statut_absence` n'est pas saisi : il dit si la planification a déjà été
        // reportée dans les absences. Il est transporté tel quel pour qu'une
        // modification ne le remette pas à zéro.
        statut_absence: new FormControl<number>(0),
        uid: new FormControl(''),
    }, {validators: PlanificationModalComponent.ordreDesDates});

    // Étape 1 : qui et quel type. Étape 2 : l'année et la période.
    etape: 1 | 2 = 1;
    private readonly champsEtape1 = ['agent_en_absence', 'remplacant_absence', 'type_absence'];

    errorTexte = '';
    isloading = false;
    users: any = [];

    dataAgentAbsent: any[] = [];
    dataRemplace: any[] = [];
    dataTypeAbsence: any[] = [];
    private agentAbsentId = '';

    // Calcul de la date de fin
    calculLoading = false;
    calculErreur = '';
    calculInfo = '';
    /** Rappel de ce que le serveur a appliqué : « 30 jours ouvrés ». */
    calculResume = '';
    private calculJeton = 0;
    /** Vrai pendant l'hydratation : le recalcul ne doit pas écraser l'enregistré. */
    private hydratation = false;

    /** Une planification se projette dans l'avenir : pas de borne en arrière. */
    disabledAnnee = (current: Date): boolean => {
        return !!current && current.getFullYear() > moment().year() + 2;
    };

    get estEdition(): boolean {
        return !!this.validationForm.value.uid;
    }

    /** Vrai quand la planification a déjà été reportée dans les absences. */
    get consommee(): boolean {
        return Number(this.validationForm.value.statut_absence ?? 0) === 1;
    }

    @HostListener('document:keydown.escape')
    handleEscKey() {
        this.closeModal();
    }

    constructor(private autor: Authorization, private httService: HttpService) {
        this.users = this.autor.getInfosUsers();
        this.viewCompte(this.users?.datasociete?.uid);
        this.showTypeAbsence(this.users?.datasociete?.uid);

        // Les quatre champs dont dépend le calcul de la date de fin.
        ['type_absence', 'date_start', 'agent_en_absence', 'jour_ouvrable', 'absence_year_at']
            .forEach(nom => this.validationForm.get(nom)?.valueChanges.subscribe(() => this.calculerDates()));
    }

    ngOnChanges(changes: SimpleChanges) {
        const row = changes['dataLigne']?.currentValue;
        if (!row) return;

        this.errorTexte = '';
        this.etape = 1;
        this.agentAbsentId = row?._idagent || '';

        // Les listes déroulantes arrivent par le réseau : on hydrate après elles,
        // sinon le select2 n'a pas encore l'option à sélectionner.
        setTimeout(() => {
            // Les dates enregistrées font foi : on bloque le recalcul le temps du patch.
            this.hydratation = true;
            this.validationForm.patchValue({
                agent_en_absence: row?._idagent || '',
                remplacant_absence: row?._idremplacant || '',
                type_absence: row?._idtype || '',
                date_start: this.toDate(row?._debut),
                date_end: this.toDate(row?._fin),
                absence_year_at: this.anneeHydratee(row),
                statut_absence: Number(row?.statut_absence ?? 0),
                uid: row?.uid || '',
            });
            this.hydratation = false;
            this.buildRemplacants();
        }, 400);
    }

    private toDate(valeur: any): any {
        if (!valeur) return '';
        let m = moment(valeur, 'YYYY-MM-DD', true);
        if (!m.isValid()) m = moment(valeur, 'DD-MM-YYYY', true);
        if (!m.isValid()) m = moment(valeur);
        return m.isValid() ? m.toDate() : '';
    }

    private anneeHydratee(row: any): Date {
        const annee = row?.absence_year_at ? `${row.absence_year_at}` : '';
        const m = moment(annee, 'YYYY', true);
        if (m.isValid()) return m.startOf('year').toDate();
        const debut = this.toDate(row?._debut);
        return debut ? moment(debut).startOf('year').toDate() : moment().startOf('year').toDate();
    }

    /** L'API attend un entier ; le formulaire tient l'année en Date. */
    private anneeEntiere(valeur: any): number {
        const m = moment(valeur);
        return m.isValid() ? Number(m.format('YYYY')) : Number(`${valeur}`.slice(0, 4)) || moment().year();
    }

    private anneeTexte(valeur: any): string {
        const m = moment(valeur);
        return m.isValid() ? m.format('YYYY') : `${valeur || ''}`;
    }

    private buildRemplacants(): void {
        this.dataRemplace = this.dataAgentAbsent.filter((d: any) => d.value !== this.agentAbsentId);
    }

    selectAgent(event: any): void {
        if (event?.value && event.value === this.agentAbsentId) {
            this.buildRemplacants();
            return;
        }
        this.agentAbsentId = event?.value || '';
        this.validationForm.get('remplacant_absence')?.setValue('');
        this.validationForm.get('remplacant_absence')?.markAsUntouched();
        this.buildRemplacants();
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
     * Demande au serveur la date de fin de la période planifiée.
     * Même appel que le popup d'autorisation d'absence : le type donne la durée,
     * la bascule dit si le décompte saute les week-ends.
     */
    calculerDates(): void {
        if (this.hydratation) return;

        const v: any = this.validationForm.value;
        const type = v.type_absence;
        const debut = v.date_start;

        if (!type || !debut) {
            this.calculErreur = '';
            this.calculResume = '';
            this.calculLoading = false;
            this.calculJeton++;   // une réponse encore en vol ne doit plus rien écrire
            this.validationForm.patchValue({date_end: ''}, {emitEvent: false});
            this.calculInfo = !type && !debut
                ? "Choisissez le type d'absence et la date de début pour obtenir la date de fin."
                : (!type ? "Choisissez le type d'absence pour obtenir la date de fin."
                    : "Validez la date de début (calendrier ou touche Entrée) pour obtenir la date de fin.");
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
            `annee_conge=${encodeURIComponent(this.anneeTexte(v.absence_year_at))}`,
            `uiduser=${encodeURIComponent(v.agent_en_absence || '')}`,
        ].join('&');

        this.httService.getData(
            `${environment.api_url}auth/:calcul-date-fin-conge?${params}`,
            false,
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                // Réponse d'une saisie déjà remplacée : on la jette.
                if (jeton !== this.calculJeton) return;
                this.calculLoading = false;

                const corps = res?.body || {};
                const brut = corps?.data ?? corps;
                const bloc = Array.isArray(brut) ? (brut[0] || {}) : (brut || {});
                const source: any = {...corps, ...bloc};

                if (source.valid === false) {
                    this.validationForm.patchValue({date_end: ''}, {emitEvent: false});
                    this.calculErreur = source?.message || source?.erreur
                        || "Ce type d'absence ne permet pas de calculer une date de fin (solde épuisé ?).";
                    return;
                }

                const fin = this.toDate(this.lire(source, ['date_fin', 'datefin', 'date_fin_conge', 'dateFin']));
                this.validationForm.patchValue({date_end: fin || ''}, {emitEvent: false});

                const duree = this.lire(source, ['duree_appliquee', 'duree', 'nb_jours']);
                const mode = this.lire(source, ['mode_calcul']);
                if (fin && duree) {
                    this.calculResume = `${duree} ${mode ? `${mode}`.toLowerCase() : 'jour(s)'} appliqué(s).`;
                }
                if (!fin) {
                    this.calculErreur = source?.message || "Impossible de calculer la date de fin pour ce type d'absence.";
                }
            })
            .catch((err) => {
                if (jeton !== this.calculJeton) return;
                this.calculLoading = false;
                this.calculErreur = err?.error?.err?.message || "Le calcul de la date de fin a échoué.";
            });
    }

    /** Nombre de jours couverts, rappelé sous les deux dates. */
    get dureeTexte(): string {
        const v: any = this.validationForm.value;
        if (!v.date_start || !v.date_end) return '';
        const n = moment(v.date_end).diff(moment(v.date_start), 'days') + 1;
        return n > 0 ? `Période de ${n} jour${n > 1 ? 's' : ''}.` : '';
    }

    // ── Étapes ───────────────────────────────────────────────────────

    get etape1Valide(): boolean {
        return this.champsEtape1.every(nom => !!this.validationForm.get(nom)?.valid);
    }

    allerEtape2(): void {
        if (!this.etape1Valide) {
            // Ne marquer que l'étape affichée : signaler des champs non encore vus serait absurde.
            this.champsEtape1.forEach(nom => this.validationForm.get(nom)?.markAsTouched());
            return;
        }
        this.errorTexte = '';
        this.etape = 2;
    }

    retourEtape1(): void {
        this.etape = 1;
    }

    // ── Enregistrement ───────────────────────────────────────────────

    submitForm(): void {
        // La touche Entrée depuis l'étape 1 fait avancer, elle n'enregistre pas.
        if (this.etape === 1) {
            this.allerEtape2();
            return;
        }

        this.errorTexte = '';
        this.validationForm.markAllAsTouched();
        if (!this.validationForm.valid) {
            if (!this.etape1Valide) this.etape = 1;
            return;
        }

        this.isloading = true;
        const v: any = this.validationForm.value;
        const payload = {
            "action": v.uid ? 2 : 1,
            "uid": v.uid || '',
            "idsociete": this.users?.datasociete?.uid ?? '',
            "agent_en_absence": v.agent_en_absence,
            "remplacant_absence": v.remplacant_absence,
            "type_absence": v.type_absence,
            "date_start": moment(v.date_start).format('YYYY-MM-DD'),
            "date_end": moment(v.date_end).format('YYYY-MM-DD'),
            "statut_absence": Number(v.statut_absence ?? 0),
            "absence_year_at": this.anneeEntiere(v.absence_year_at),
        };

        this.httService.postData(
            `${environment.api_url}auth/:save-planning-absence`,
            payload,
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.isloading = false;
                if (res?.body?.status || res?.body?.success) {
                    this.closeModal(true);
                    Swal.fire({
                        title: res?.body?.message || 'Planification enregistrée',
                        icon: 'success',
                        confirmButtonText: 'OK',
                    });
                } else {
                    this.errorTexte = res?.body?.message || 'Une erreur est survenue !';
                }
            })
            .catch((err) => {
                this.isloading = false;
                this.errorTexte = err?.error?.err?.message || 'Une erreur est survenue !';
            });
    }

    closeModal(e?: boolean): void {
        this.modalOpen.emit(e || false);
    }

    /** La période doit se tenir à l'endroit. */
    private static ordreDesDates(control: AbstractControl): ValidationErrors | null {
        const debut = control.get('date_start')?.value;
        const fin = control.get('date_end')?.value;
        if (debut && fin && new Date(debut) > new Date(fin)) {
            return {dateInvalide: true};
        }
        return null;
    }

    // ── Listes déroulantes ───────────────────────────────────────────

    viewCompte(idsociete: string = ''): void {
        this.dataAgentAbsent = [];
        this.httService.getData(
            `${environment.api_url}auth/:liste-des-comptes?idsociete=${idsociete}&idpersonnel=`,
            false,
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                if (res?.body?.status || res?.body?.success) {
                    this.dataAgentAbsent = (res.body.data || []).map((e: any) => ({
                        label: `${e?.datapersonnel?.nom || ''} ${e?.datapersonnel?.prenom || ''}`.trim(),
                        value: e?.uid || e?.id,
                    }));
                    // En modification, les comptes arrivent après ngOnChanges.
                    this.buildRemplacants();
                }
            })
            .catch(() => {
            });
    }

    showTypeAbsence(idsociete: string = ''): void {
        this.dataTypeAbsence = [];
        this.httService.getData(
            `${environment.api_url}auth/:save-type-absence?idsociete=${idsociete}`,
            false,
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                if (res?.body?.status || res?.body?.success) {
                    this.dataTypeAbsence = (res.body.data || []).map((e: any) => ({
                        label: e?.lib_type_absence || e?.libelle || e?.type_absence,
                        value: e?.uid || e?.id,
                    }));
                }
            })
            .catch(() => {
            });
    }
}
