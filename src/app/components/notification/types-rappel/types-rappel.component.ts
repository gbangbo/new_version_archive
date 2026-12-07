import {Component, OnInit} from '@angular/core';
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {NzTooltipDirective} from "ng-zorro-antd/tooltip";
import moment from "moment";
import Swal from "sweetalert2";

import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import {ListeBase} from "../shared/liste-base";
import {ACTION_SUPPRIMER, champ, EP_TYPES_RAPPEL, lignesDeReponse} from "../shared/notification-api";
import {TypeRappelModalComponent} from "./type-rappel-modal/type-rappel-modal.component";

/**
 * Référentiel des types de rappel (`api/:io-types-rappel`).
 * Deux champs seulement : `code_type_rappel` et `lib_type_rappel`.
 */
@Component({
    selector: 'app-types-rappel',
    imports: [CommonModule, FormsModule, CardComponent, FeatherIconComponent,
        NzTooltipDirective, TypeRappelModalComponent],
    templateUrl: './types-rappel.component.html',
    styleUrl: '../shared/liste.scss',
})
export class TypesRappelComponent extends ListeBase implements OnInit {

    private users: any = [];
    modalOpen: boolean = false;
    dataLigne: any = {};

    constructor(private autor: Authorization, private httService: HttpService) {
        super();
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.charger();
    }

    charger(): void {
        this.isloading = true;
        this.httService.getData(
            `${environment.api_url}${EP_TYPES_RAPPEL}?uid=`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.isloading = false;
                const body = res?.body || {};
                if (!(body.status || body.success)) {
                    this.poserDonnees([]);
                    return;
                }
                this.poserDonnees(lignesDeReponse(body).map((e: any) => ({
                    ...e,
                    code_type_rappel: champ(e, ['code_type_rappel', 'code']),
                    lib_type_rappel: champ(e, ['lib_type_rappel', 'libelle_type_rappel', 'libelle']),
                    created_at: e?.created_at ? moment(e.created_at).format('DD/MM/YYYY') : '',
                })));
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
            title: 'Supprimer ce type de rappel ?',
            text: row?.lib_type_rappel || '',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Supprimer',
            cancelButtonText: 'Annuler',
        }).then(choix => {
            if (!choix.isConfirmed) return;
            const payload = {
                action: ACTION_SUPPRIMER,
                uid: row?.uid || '',
            };
            this.httService.postData(`${environment.api_url}${EP_TYPES_RAPPEL}`, payload, this.users?.access_token || '')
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
