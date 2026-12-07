import {Component, OnInit} from '@angular/core';
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {NzTooltipDirective} from "ng-zorro-antd/tooltip";
import Swal from "sweetalert2";

import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import {ListeBase} from "../shared/liste-base";
import {
    ACTION_SUPPRIMER, champ, EP_REGLES_RAPPEL, EP_TYPES_ABSENCE, lignesDeReponse, versBooleen
} from "../shared/notification-api";
import {RegleRappelModalComponent} from "./regle-rappel-modal/regle-rappel-modal.component";

/**
 * Règles de rappel de reprise (`api/:io-configurations-rappel-reprise`).
 *
 * Une règle se rattache à un **type d'absence** et dit combien de jours
 * avant la reprise le rappel part, à quelle fréquence il est repris, à
 * quelle heure, et qui le reçoit.
 *
 * Le schéma ne renvoie que l'identifiant numérique du type d'absence : le
 * libellé est retrouvé dans le référentiel RH (`auth/:save-type-absence`).
 */
@Component({
    selector: 'app-regles-rappel',
    imports: [CommonModule, FormsModule, CardComponent, FeatherIconComponent,
        NzTooltipDirective, RegleRappelModalComponent],
    templateUrl: './regles-rappel.component.html',
    styleUrl: '../shared/liste.scss',
})
export class ReglesRappelComponent extends ListeBase implements OnInit {

    private users: any = [];
    modalOpen: boolean = false;
    dataLigne: any = {};

    /** id numérique du type d'absence → libellé. */
    private libellesAbsence = new Map<string, string>();

    constructor(private autor: Authorization, private httService: HttpService) {
        super();
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.chargerTypesAbsence().then(() => this.charger());
    }

    /** Référentiel RH : sert à nommer la colonne « Type d'absence ». */
    private chargerTypesAbsence(): Promise<any> {
        const idsociete = this.users?.datasociete?.uid || this.users?.uidsociete || '';
        return this.httService.getData(
            `${environment.api_url}${EP_TYPES_ABSENCE}?idsociete=${idsociete}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                const body = res?.body || {};
                if (!(body.status || body.success)) return;
                lignesDeReponse(body).forEach((e: any) => {
                    const libelle = champ(e, ['lib_type_absence', 'libelle_type_absence', 'libelle']);
                    if (e?.id !== undefined && e?.id !== null) {
                        this.libellesAbsence.set(String(e.id), libelle);
                    }
                    if (e?.uid) {
                        this.libellesAbsence.set(String(e.uid), libelle);
                    }
                });
            })
            .catch(() => undefined);
    }

    charger(): void {
        this.isloading = true;
        this.httService.getData(
            `${environment.api_url}${EP_REGLES_RAPPEL}?uid=`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.isloading = false;
                const body = res?.body || {};
                if (!(body.status || body.success)) {
                    this.poserDonnees([]);
                    return;
                }
                this.poserDonnees(lignesDeReponse(body).map((e: any) => {
                    const idAbsence = champ(e, ['type_absence', 'idtype_absence'], '');
                    const destinataires: string[] = [];
                    if (versBooleen(e?.envoyer_agent)) destinataires.push('Agent');
                    if (versBooleen(e?.envoyer_drh)) destinataires.push('DRH');
                    if (versBooleen(e?.envoyer_remplacant)) destinataires.push('Remplaçant');
                    if (versBooleen(e?.envoyer_directrice)) destinataires.push('Directrice');
                    return {
                        ...e,
                        type_absence_libelle: this.libellesAbsence.get(String(idAbsence))
                            || e?.datatype_absence?.lib_type_absence
                            || (idAbsence !== '' ? `Type #${idAbsence}` : ''),
                        jours_avant: champ(e, ['jours_avant'], 0),
                        frequence_jours: champ(e, ['frequence_jours'], 0),
                        heure_envoi: String(champ(e, ['heure_envoi'], '')).slice(0, 5),
                        destinataires: destinataires.join(', '),
                        apres_date: versBooleen(e?.rappeler_apres_date),
                        actif: versBooleen(e?.actif, true),
                        etat: versBooleen(e?.actif, true) ? 'Active' : 'Inactive',
                    };
                }));
            })
            .catch(() => {
                this.isloading = false;
                this.poserDonnees([]);
            });
    }

    openModal(row?: any): void {
        this.dataLigne = row || {};
        this.modalOpen = true;
    }

    handleModal(rafraichir: boolean): void {
        if (rafraichir) {
            this.charger();
        }
        this.modalOpen = false;
    }

    supprimer(row: any): void {
        Swal.fire({
            title: 'Supprimer cette règle ?',
            text: row?.type_absence_libelle || '',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Supprimer',
            cancelButtonText: 'Annuler',
        }).then(choix => {
            if (!choix.isConfirmed) return;
            const payload = {
                action: ACTION_SUPPRIMER,
                uid: row?.uid ?? row?.id ?? '',
            };
            this.httService.postData(`${environment.api_url}${EP_REGLES_RAPPEL}`, payload, this.users?.access_token || '')
                .toPromise()
                .then((res: any) => {
                    const ok = res?.body?.status || res?.body?.success;
                    if (ok) {
                        this.charger();
                    }
                    Swal.fire({
                        title: res?.body?.message,
                        icon: ok ? 'success' : 'error',
                        confirmButtonText: 'OK'
                    });
                })
                .catch((err: any) => {
                    Swal.fire({
                        title: err?.error?.err?.message || 'Une erreur est survenue !',
                        icon: 'error',
                        confirmButtonText: 'OK'
                    });
                });
        });
    }
}
