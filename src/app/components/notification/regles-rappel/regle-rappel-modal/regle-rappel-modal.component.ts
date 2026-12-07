import {Component, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges} from '@angular/core';
import {CommonModule} from "@angular/common";
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import {Select2Module} from "ng-select2-component";
import Swal from "sweetalert2";

import {Authorization} from "../../../../protect/authorization.service";
import {HttpService} from "../../../../core/http.service";
import {environment} from "../../../../../environments/environment";
import {Select2OverlayWidthDirective} from "../../../../shared/directives/select2-overlay-width.directive";
import {
    ACTION_CREER, ACTION_MODIFIER, champ, EP_REGLES_RAPPEL, EP_TYPES_ABSENCE, lignesDeReponse, versBooleen
} from "../../shared/notification-api";

/**
 * Création / modification d'une règle de rappel de reprise
 * (`api/:io-configurations-rappel-reprise`).
 *
 * `type_absence` est l'identifiant **numérique** du type d'absence du
 * module RH : la liste vient de `auth/:save-type-absence`, et c'est `id`
 * qui part, pas `uid`.
 */
@Component({
    selector: 'app-regle-rappel-modal',
    imports: [CommonModule, FormsModule, ReactiveFormsModule, Select2Module, Select2OverlayWidthDirective],
    templateUrl: './regle-rappel-modal.component.html',
    styleUrl: '../../shared/popup.scss',
})
export class RegleRappelModalComponent implements OnChanges {
    @Output() modalOpen = new EventEmitter<boolean>();
    @Input() dataLigne: any;

    validationForm = new FormGroup({
        type_absence: new FormControl<string>('', Validators.required),
        jours_avant: new FormControl<number | null>(null, Validators.required),
        frequence_jours: new FormControl<number | null>(null),
        heure_envoi: new FormControl<string>('08:00'),
        rappeler_apres_date: new FormControl<boolean>(false),
        envoyer_agent: new FormControl<boolean>(true),
        envoyer_drh: new FormControl<boolean>(false),
        envoyer_remplacant: new FormControl<boolean>(false),
        envoyer_directrice: new FormControl<boolean>(false),
        actif: new FormControl<boolean>(true),
        uid: new FormControl<string>(''),
    });

    isloading: boolean = false;
    loadingTypes: boolean = false;
    errorTexte: string = '';
    users: any = [];
    dataTypesAbsence: any[] = [];

    /** Les types doivent être servis avant de poser la valeur du select. */
    private typesPrets: Promise<any> = Promise.resolve();

    @HostListener('document:keydown.escape')
    handleEscKey() {
        this.closeModal();
    }

    constructor(private autor: Authorization, private httService: HttpService) {
        this.users = this.autor.getInfosUsers();
        this.typesPrets = this.chargerTypesAbsence();
    }

    ngOnChanges(changes: SimpleChanges) {
        const ligne = changes['dataLigne']?.currentValue;
        if (!ligne || !Object.keys(ligne).length) {
            return;
        }
        this.typesPrets.then(() => this.validationForm.patchValue({
            uid: String(ligne?.uid ?? ligne?.id ?? ''),
            type_absence: String(champ(ligne, ['type_absence', 'idtype_absence'], '')),
            jours_avant: Number(champ(ligne, ['jours_avant'], 0)) || null,
            frequence_jours: Number(champ(ligne, ['frequence_jours'], 0)) || null,
            heure_envoi: String(champ(ligne, ['heure_envoi'], '08:00')).slice(0, 5),
            rappeler_apres_date: versBooleen(ligne?.rappeler_apres_date),
            envoyer_agent: versBooleen(ligne?.envoyer_agent),
            envoyer_drh: versBooleen(ligne?.envoyer_drh),
            envoyer_remplacant: versBooleen(ligne?.envoyer_remplacant),
            envoyer_directrice: versBooleen(ligne?.envoyer_directrice),
            actif: versBooleen(ligne?.actif, true),
        }));
    }

    private chargerTypesAbsence(): Promise<any> {
        this.loadingTypes = true;
        const idsociete = this.users?.datasociete?.uid || this.users?.uidsociete || '';
        return this.httService.getData(
            `${environment.api_url}${EP_TYPES_ABSENCE}?idsociete=${idsociete}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.loadingTypes = false;
                const body = res?.body || {};
                if (!(body.status || body.success)) return;
                this.dataTypesAbsence = lignesDeReponse(body).map((d: any) => ({
                    label: champ(d, ['lib_type_absence', 'libelle_type_absence', 'libelle']),
                    // L'API des règles attend l'identifiant numérique
                    value: String(d?.id ?? d?.uid ?? ''),
                }));
            })
            .catch(() => {
                this.loadingTypes = false;
            });
    }

    /** Bascule un des interrupteurs du formulaire. */
    basculer(nom: 'rappeler_apres_date' | 'envoyer_agent' | 'envoyer_drh'
        | 'envoyer_remplacant' | 'envoyer_directrice' | 'actif'): void {
        this.validationForm.get(nom)?.setValue(!this.validationForm.get(nom)?.value);
    }

    /** Au moins un destinataire doit être coché. */
    get aucunDestinataire(): boolean {
        const v = this.validationForm.value;
        return !v.envoyer_agent && !v.envoyer_drh && !v.envoyer_remplacant && !v.envoyer_directrice;
    }

    submitForm() {
        this.errorTexte = '';
        this.validationForm.markAllAsTouched();
        if (!this.validationForm.valid) {
            return;
        }
        if (this.aucunDestinataire) {
            this.errorTexte = 'Choisissez au moins un destinataire pour ce rappel.';
            return;
        }

        this.isloading = true;
        const v = this.validationForm.value;
        const payload = {
            action: v.uid ? ACTION_MODIFIER : ACTION_CREER,
            uid: v.uid ? Number(v.uid) : '',
            type_absence: Number(v.type_absence),
            jours_avant: Number(v.jours_avant ?? 0),
            frequence_jours: Number(v.frequence_jours ?? 0),
            heure_envoi: v.heure_envoi || '',
            actif: !!v.actif,
            rappeler_apres_date: !!v.rappeler_apres_date,
            envoyer_agent: !!v.envoyer_agent,
            envoyer_drh: !!v.envoyer_drh,
            envoyer_remplacant: !!v.envoyer_remplacant,
            envoyer_directrice: !!v.envoyer_directrice,
        };

        this.httService.postData(`${environment.api_url}${EP_REGLES_RAPPEL}`, payload, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                if (res?.body?.status || res?.body?.success) {
                    this.closeModal(true);
                    Swal.fire({
                        title: res?.body?.message,
                        icon: 'success',
                        confirmButtonText: 'OK'
                    });
                } else {
                    this.errorTexte = res?.body?.message || 'Une erreur est survenue !';
                }
            })
            .catch((err: any) => {
                this.isloading = false;
                this.errorTexte = err?.error?.err?.message || 'Une erreur est survenue !';
            });
    }

    closeModal(e?: boolean) {
        this.modalOpen.emit(e || false);
    }
}
