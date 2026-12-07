import {Component, OnInit} from '@angular/core';
import {CommonModule} from "@angular/common";
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import Swal from "sweetalert2";

import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import {
    ACTION_CREER, ACTION_MODIFIER, champ, EP_PARAMETRES_EMAIL, lignesDeReponse, versBooleen
} from "../shared/notification-api";

/**
 * Paramètres d'envoi des notifications de la société
 * (`api/:io-parametres-email-societe`).
 *
 * Un seul enregistrement par société : l'écran est un formulaire, pas une
 * liste. `use_tls` et `use_ssl` sont deux booléens distincts côté API ; ils
 * sont présentés ici comme un seul choix, deux chiffrements ne pouvant pas
 * être actifs en même temps.
 */
@Component({
    selector: 'app-parametres-email',
    imports: [CommonModule, FormsModule, ReactiveFormsModule, CardComponent],
    templateUrl: './parametres-email.component.html',
    styleUrl: './parametres-email.component.scss',
})
export class ParametresEmailComponent implements OnInit {

    private users: any = [];
    isloading: boolean = false;
    isSaving: boolean = false;
    errorTexte: string = '';
    showPassword: boolean = false;

    validationForm = new FormGroup({
        host: new FormControl('', Validators.required),
        port: new FormControl<number | null>(587, Validators.required),
        username: new FormControl(''),
        password: new FormControl(''),
        securite: new FormControl<'tls' | 'ssl' | 'aucune'>('tls'),
        timeout: new FormControl<number | null>(30),
        from_email: new FormControl('', [Validators.required, Validators.email]),
        from_name: new FormControl(''),
        email_drh: new FormControl('', Validators.email),
        email_directrice: new FormControl('', Validators.email),
        actif: new FormControl<boolean>(true),
        uidparametre: new FormControl(''),
    });

    constructor(private autor: Authorization, private httService: HttpService) {
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.charger();
    }

    private get idsociete(): string {
        return this.users?.datasociete?.uid || this.users?.uidsociete || '';
    }

    charger(): void {
        this.isloading = true;
        this.errorTexte = '';
        this.httService.getData(
            `${environment.api_url}${EP_PARAMETRES_EMAIL}?uidparametre=&idsociete=${this.idsociete}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.isloading = false;
                const body = res?.body || {};
                if (!(body.status || body.success)) return;

                // La fiche arrive seule ou dans une liste d'un seul élément.
                const lignes = lignesDeReponse(body);
                const fiche = lignes.length
                    ? lignes[0]
                    : (body.data && !Array.isArray(body.data) ? body.data : null);
                if (!fiche) return;

                const ssl = versBooleen(fiche?.use_ssl);
                const tls = versBooleen(fiche?.use_tls);

                this.validationForm.patchValue({
                    uidparametre: champ(fiche, ['uidparametre', 'uid']),
                    host: champ(fiche, ['host']),
                    port: Number(champ(fiche, ['port'], 587)) || 587,
                    username: champ(fiche, ['username']),
                    // Le mot de passe n'est jamais renvoyé en clair : champ
                    // laissé vide, et un envoi vide ne doit pas l'écraser.
                    password: '',
                    securite: ssl ? 'ssl' : (tls ? 'tls' : 'aucune'),
                    timeout: Number(champ(fiche, ['timeout'], 30)) || 30,
                    from_email: champ(fiche, ['from_email']),
                    from_name: champ(fiche, ['from_name']),
                    email_drh: champ(fiche, ['email_drh']),
                    email_directrice: champ(fiche, ['email_directrice']),
                    actif: versBooleen(fiche?.actif, true),
                });
            })
            .catch(() => {
                this.isloading = false;
            });
    }

    submitForm(): void {
        this.errorTexte = '';
        this.validationForm.markAllAsTouched();
        if (!this.validationForm.valid) {
            return;
        }

        this.isSaving = true;
        const v = this.validationForm.value;
        const payload: any = {
            action: v.uidparametre ? ACTION_MODIFIER : ACTION_CREER,
            uidparametre: v.uidparametre || '',
            idsociete: this.idsociete,
            host: v.host,
            port: Number(v.port ?? 0),
            username: v.username || '',
            use_tls: v.securite === 'tls',
            use_ssl: v.securite === 'ssl',
            timeout: Number(v.timeout ?? 0),
            from_email: v.from_email,
            from_name: v.from_name || '',
            email_drh: v.email_drh || '',
            email_directrice: v.email_directrice || '',
            actif: !!v.actif,
        };
        // Champ laissé vide en modification : on ne remplace pas le mot de
        // passe déjà enregistré côté serveur.
        if (v.password) {
            payload.password = v.password;
        }

        this.httService.postData(`${environment.api_url}${EP_PARAMETRES_EMAIL}`, payload, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isSaving = false;
                if (res?.body?.status || res?.body?.success) {
                    Swal.fire({
                        title: res?.body?.message,
                        icon: 'success',
                        confirmButtonText: 'OK'
                    });
                    this.charger();
                } else {
                    this.errorTexte = res?.body?.message || 'Une erreur est survenue !';
                }
            })
            .catch((err: any) => {
                this.isSaving = false;
                this.errorTexte = err?.error?.err?.message || 'Une erreur est survenue !';
            });
    }

    togglePasswordVisibility(): void {
        this.showPassword = !this.showPassword;
    }
}
