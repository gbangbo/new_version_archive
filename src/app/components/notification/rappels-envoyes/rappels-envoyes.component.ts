import {Component, OnInit} from '@angular/core';
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {NzTooltipDirective} from "ng-zorro-antd/tooltip";
import moment from "moment";

import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import {ListeBase} from "../shared/liste-base";
import {champ, EP_RAPPELS_EMAIL, EP_TYPES_RAPPEL, lignesDeReponse} from "../shared/notification-api";

/**
 * Journal des rappels email (`api/:io-rappels-email`).
 *
 * Écran de consultation : les rappels sont produits par les règles, on ne
 * les crée pas à la main. Le schéma porte `date_programme` (prévu),
 * `date_envoi` (parti), `destinataires` (tableau), `sujet`, `statut` et
 * `message_erreur` en cas d'échec.
 */
@Component({
    selector: 'app-rappels-envoyes',
    imports: [CommonModule, FormsModule, CardComponent, FeatherIconComponent, NzTooltipDirective],
    templateUrl: './rappels-envoyes.component.html',
    styleUrl: '../shared/liste.scss',
})
export class RappelsEnvoyesComponent extends ListeBase implements OnInit {

    private users: any = [];
    /** id / uid du type de rappel → libellé. */
    private libellesType = new Map<string, string>();

    constructor(private autor: Authorization, private httService: HttpService) {
        super();
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.chargerTypes().then(() => this.charger());
    }

    /** Le journal ne renvoie que l'identifiant du type : on le nomme. */
    private chargerTypes(): Promise<any> {
        return this.httService.getData(
            `${environment.api_url}${EP_TYPES_RAPPEL}?uid=`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                const body = res?.body || {};
                if (!(body.status || body.success)) return;
                lignesDeReponse(body).forEach((e: any) => {
                    const libelle = champ(e, ['lib_type_rappel', 'libelle_type_rappel', 'libelle']);
                    if (e?.id !== undefined && e?.id !== null) this.libellesType.set(String(e.id), libelle);
                    if (e?.uid) this.libellesType.set(String(e.uid), libelle);
                });
            })
            .catch(() => undefined);
    }

    charger(): void {
        this.isloading = true;
        this.httService.getData(
            `${environment.api_url}${EP_RAPPELS_EMAIL}?uid=`,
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
                    const statutBrut = String(champ(e, ['statut'], '')).toLowerCase();
                    const idType = champ(e, ['type_rappel'], '');
                    const destinataires = e?.destinataires;
                    const envoi = champ(e, ['date_envoi']);
                    const prevu = champ(e, ['date_programme']);
                    return {
                        ...e,
                        type_rappel_libelle: this.libellesType.get(String(idType))
                            || e?.datatype_rappel?.lib_type_rappel
                            || (idType !== '' ? `Type #${idType}` : ''),
                        destinataires_texte: Array.isArray(destinataires)
                            ? destinataires.join(', ')
                            : String(destinataires || ''),
                        sujet: champ(e, ['sujet']),
                        statut: champ(e, ['statut'], '—'),
                        envoye: statutBrut.includes('envoy') || statutBrut === 'ok' || statutBrut === 'success',
                        echoue: statutBrut.includes('echec') || statutBrut.includes('échec')
                            || statutBrut === 'error' || statutBrut === 'ko',
                        message_erreur: champ(e, ['message_erreur']),
                        date_envoi: envoi ? moment(envoi).format('DD/MM/YYYY HH:mm') : '',
                        date_programme: prevu ? moment(prevu).format('DD/MM/YYYY') : '',
                    };
                }));
            })
            .catch(() => {
                this.isloading = false;
                this.poserDonnees([]);
            });
    }
}
