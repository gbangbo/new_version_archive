import {Component, EventEmitter, HostListener, Input, Output, SimpleChanges} from '@angular/core';
import {CommonModule} from "@angular/common";
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import {NzDatePickerModule} from "ng-zorro-antd/date-picker";
import moment from "moment";
import Swal from "sweetalert2";

import {environment} from "../../../../../environments/environment";
import {Authorization} from "../../../../protect/authorization.service";
import {HttpService} from "../../../../core/http.service";

/**
 * ══ REPORT D'UNE PLANIFICATION DANS LES ABSENCES ════════════════════════════
 *
 * Même coque `fi-*` que les autres popups RH, en **trois étapes** :
 *   1. ce qui est planifié — rien à saisir, tout vient de la ligne ;
 *   2. ce que l'absence exige en plus : le motif, l'année de congé, la reprise ;
 *   3. la validation, qui déclenche les deux appels.
 *
 * Deux appels, dans cet ordre :
 *   - `auth/:save-autorisation-absence` (action 1), exactement comme le popup
 *     de /rh/absence : c'est lui qui crée l'absence réelle ;
 *   - `auth/:save-planning-absence` (action 2, `statut_absence: 1`), qui ferme
 *     la transition pour qu'elle ne puisse pas se refaire.
 */
@Component({
    selector: 'app-consommer-modal',
    imports: [CommonModule, FormsModule, ReactiveFormsModule, NzDatePickerModule],
    templateUrl: './consommer-modal.component.html',
    styleUrl: './consommer-modal.component.scss',
})
export class ConsommerModalComponent {

    @Output() modalOpen = new EventEmitter<boolean>();
    @Input() dataLigne: any;

    // Le motif est obligatoire côté absence et n'existe pas dans le planning.
    // L'année de congé et la date de reprise sont proposées, puis ajustables.
    public validationForm = new FormGroup({
        motif_absence: new FormControl('', Validators.required),
        annee_absence: new FormControl<any>(moment().startOf('year').toDate(), Validators.required),
        date_reprise: new FormControl<any>('', Validators.required),
    });

    etape: 1 | 2 | 3 = 1;
    errorTexte = '';
    isloading = false;
    /** Vrai une fois l'absence créée : interdit un second envoi. */
    private absenceCreee = false;
    users: any = [];

    constructor(private autor: Authorization, private httService: HttpService) {
        this.users = this.autor.getInfosUsers();
    }

    @HostListener('document:keydown.escape')
    handleEscKey() {
        if (!this.isloading) this.closeModal();
    }

    ngOnChanges(changes: SimpleChanges) {
        const row = changes['dataLigne']?.currentValue;
        if (!row) return;

        this.etape = 1;
        this.errorTexte = '';
        this.absenceCreee = false;

        this.validationForm.patchValue({
            motif_absence: `${row?.type_absence || 'Absence'} planifié(e) — ${row?.periode || ''}`.trim(),
            annee_absence: this.anneeProposee(row),
            date_reprise: row?._fin ? this.repriseApres(row._fin) : '',
        });
    }

    // ── Récapitulatif (étapes 1 et 3) ────────────────────────────────

    get agent(): string {
        return this.dataLigne?.lib_agent_absence || '—';
    }

    get remplacant(): string {
        return this.dataLigne?.lib_agent_remplacant || '—';
    }

    get type(): string {
        return this.dataLigne?.type_absence || '—';
    }

    get periode(): string {
        return this.dataLigne?.periode || '—';
    }

    get duree(): string {
        return this.dataLigne?.duree || '—';
    }

    get motif(): string {
        return `${this.validationForm.value.motif_absence || ''}`.trim();
    }

    get anneeTexte(): string {
        const m = moment(this.validationForm.value.annee_absence);
        return m.isValid() ? m.format('YYYY') : '';
    }

    get repriseTexte(): string {
        const v = this.validationForm.value.date_reprise;
        return v ? moment(v).format('DD-MM-YYYY') : '—';
    }

    /** Ce qui manque dans la planification pour pouvoir créer l'absence. */
    get manquants(): string[] {
        const row = this.dataLigne || {};
        const manque: string[] = [];
        if (!row._idagent) manque.push("l'agent en absence");
        if (!row._idremplacant) manque.push('le remplaçant');
        if (!row._idtype) manque.push("le type d'absence");
        if (!row._debut) manque.push('la date de début');
        if (!row._fin) manque.push('la date de fin');
        return manque;
    }

    get planificationComplete(): boolean {
        return this.manquants.length === 0;
    }

    get etape2Valide(): boolean {
        return ['motif_absence', 'annee_absence', 'date_reprise']
            .every(nom => !!this.validationForm.get(nom)?.valid);
    }

    // ── Dates ────────────────────────────────────────────────────────

    /**
     * Reprise proposée : lendemain de la fin, week-end sauté. Les jours fériés
     * ne sont pas connus du navigateur — d'où un champ modifiable.
     */
    private repriseApres(fin: string): Date {
        const d = moment(fin, 'YYYY-MM-DD').add(1, 'day');
        while (d.day() === 0 || d.day() === 6) d.add(1, 'day');
        return d.toDate();
    }

    private anneeProposee(row: any): Date {
        const annee = `${row?.absence_year_at || ''}`;
        const m = moment(annee, 'YYYY', true);
        if (m.isValid()) return m.startOf('year').toDate();
        return row?._debut
            ? moment(row._debut, 'YYYY-MM-DD').startOf('year').toDate()
            : moment().startOf('year').toDate();
    }

    /** La reprise ne peut pas tomber avant la fin de l'absence. */
    disabledReprise = (current: Date): boolean => {
        const fin = this.dataLigne?._fin;
        if (!current || !fin) return false;
        return moment(current).isSameOrBefore(moment(fin, 'YYYY-MM-DD'), 'day');
    };

    disabledAnnee = (current: Date): boolean => {
        return !!current && current.getFullYear() > moment().year() + 2;
    };

    // ── Étapes ───────────────────────────────────────────────────────

    allerEtape(n: 1 | 2 | 3): void {
        if (n === 1) {
            this.etape = 1;
            return;
        }
        if (!this.planificationComplete) return;
        if (n === 2) {
            this.errorTexte = '';
            this.etape = 2;
            return;
        }
        if (!this.etape2Valide) {
            this.validationForm.markAllAsTouched();
            this.etape = 2;
            return;
        }
        this.errorTexte = '';
        this.etape = 3;
    }

    // ── Envoi ────────────────────────────────────────────────────────

    submitForm(): void {
        // Entrée depuis les deux premières étapes : on avance, on n'envoie pas.
        if (this.etape < 3) {
            this.allerEtape((this.etape + 1) as 2 | 3);
            return;
        }
        if (this.isloading || this.absenceCreee) return;

        this.errorTexte = '';
        this.validationForm.markAllAsTouched();
        if (!this.etape2Valide) {
            this.etape = 2;
            return;
        }
        if (!this.planificationComplete) {
            this.etape = 1;
            return;
        }

        this.isloading = true;
        const row = this.dataLigne;
        const v: any = this.validationForm.value;

        // Même corps que le popup de /rh/absence.
        const payload = {
            action: 1,
            idsociete: this.users?.datasociete?.uid ?? '',
            idautorisation_absence: '',
            agent_en_absence: row._idagent,
            remplacant_absence: row._idremplacant,
            type_absence: row._idtype,
            motif_absence: this.motif,
            date_debut: row._debut,
            date_fin: row._fin,
            date_reprise: moment(v.date_reprise).format('YYYY-MM-DD'),
            annee_absence: this.anneeTexte || moment(row._debut, 'YYYY-MM-DD').format('YYYY'),
        };

        this.httService.postData(
            `${environment.api_url}auth/:save-autorisation-absence`,
            payload,
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                if (res?.body?.status || res?.body?.success) {
                    // L'absence existe : la planification doit être marquée, sinon
                    // un second report la créerait en double.
                    this.absenceCreee = true;
                    this.marquerConsommee(res?.body?.message);
                } else {
                    this.isloading = false;
                    this.errorTexte = res?.body?.message || "L'absence n'a pas pu être créée.";
                }
            })
            .catch((err: any) => {
                this.isloading = false;
                this.errorTexte = err?.error?.err?.message || "L'absence n'a pas pu être créée.";
            });
    }

    /** Seconde étape : fermer la transition en passant `statut_absence` à 1. */
    private marquerConsommee(messageAbsence?: string): void {
        const row = this.dataLigne;

        this.httService.postData(
            `${environment.api_url}auth/:save-planning-absence`,
            {
                action: 2,
                uid: row.uid,
                idsociete: this.users?.datasociete?.uid ?? '',
                agent_en_absence: row._idagent,
                remplacant_absence: row._idremplacant,
                type_absence: row._idtype,
                date_start: row._debut,
                date_end: row._fin,
                statut_absence: 1,
                absence_year_at: Number(row.absence_year_at) || moment(row._debut, 'YYYY-MM-DD').year(),
            },
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.isloading = false;
                this.fin(!!(res?.body?.status || res?.body?.success), messageAbsence);
            })
            .catch(() => {
                this.isloading = false;
                this.fin(false, messageAbsence);
            });
    }

    /** Le popup se ferme dans les deux cas : l'absence, elle, est bien créée. */
    private fin(marquee: boolean, messageAbsence?: string): void {
        this.closeModal(true);
        Swal.fire({
            title: marquee ? 'Absence créée' : 'Absence créée, planification non marquée',
            html: marquee
                ? `${messageAbsence || "L'absence figure désormais dans la liste des absences."}`
                : "L'absence a bien été créée, mais la planification n'a pas pu être marquée comme consommée."
                  + ' Ne relancez pas le report : vous créeriez une seconde absence.',
            icon: marquee ? 'success' : 'warning',
            confirmButtonText: 'OK',
            confirmButtonColor: marquee ? '#16a34a' : '#d97706',
        });
    }

    closeModal(e?: boolean): void {
        this.modalOpen.emit(e || false);
    }
}
