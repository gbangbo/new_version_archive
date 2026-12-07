import {Component, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges} from '@angular/core';
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import {CommonModule} from "@angular/common";
import {environment} from "../../../../../../environments/environment";
import {Authorization} from "../../../../../protect/authorization.service";
import {HttpService} from "../../../../../core/http.service";
import Swal from 'sweetalert2';
import {Select2Module} from "ng-select2-component";
import {passwordMatchValidator, passwordPolicyValidator} from "../../../../../core/password.validator";

@Component({
    selector: 'app-compte-modal',
    imports: [CommonModule, FormsModule, ReactiveFormsModule, Select2Module],
    templateUrl: './compte-modal.component.html',
    styleUrl: './compte-modal.component.scss',
})
export class CompteModalComponent implements OnChanges {
    @Output() modalOpen = new EventEmitter<boolean>();
    @Input() dataLigne: any;

    validationForm = new FormGroup({
        idstatutpersonnel: new FormControl('', Validators.required),
        idroles: new FormControl('', Validators.required),
        password: new FormControl('', [passwordPolicyValidator()]),
        confirmPassword: new FormControl(''),
        uid: new FormControl(''),
    }, {
        validators: passwordMatchValidator()
    });


    @HostListener('document:keydown.escape', ['$event'])
    handleEscKey() {
        this.closeModal();
    }

    isloading: boolean = false;
    users: any = [];
    errorTexte: string = "";
    dataUser: any = [];
    dataRole: any = [];
    loadingUser: boolean = false;
    loadingRole: boolean = false;
    showPassword: boolean = false;
    showConfirmPassword: boolean = false;
    /** Vrai quand le popup est ouvert sur une ligne existante. */
    modeModification: boolean = false;

    /** Les deux listes deroulantes sont chargees avant tout pre-remplissage. */
    private chargementsPrets: Promise<any> = Promise.resolve();

    constructor(private autor: Authorization, private httService: HttpService) {
        this.users = this.autor.getInfosUsers();
        this.chargementsPrets = Promise.all([
            this.showStatutPersonnel(this.users?.datasociete?.uid || this.users?.uidsociete, '', '', '', '', ''),
            this.saveroles(this.users?.datasociete?.uid || this.users?.uidsociete, '')
        ]);
    }

    ngOnChanges(changes: SimpleChanges) {
        if (changes['dataLigne'] && changes['dataLigne']?.currentValue) {
            const ligne = changes['dataLigne'].currentValue;
            // `openModal()` passe `{}` pour une creation : on ne bascule en
            // modification que si la ligne porte vraiment quelque chose.
            this.modeModification = Object.keys(ligne || {}).length > 0;
            // On attend que `dataUser` / `dataRole` soient servis : select2 ignore
            // une valeur qui ne figure pas encore dans sa liste.
            this.chargementsPrets.then(() => this.preremplir(ligne));
        }
    }

    /** Reporte la ligne de la liste dans les deux listes deroulantes. */
    private preremplir(ligne: any): void {
        if (!ligne) {
            return;
        }
        const idstatutpersonnel = this.resoudreStatutPersonnel(ligne);
        const idroles = this.resoudreRole(ligne);
        // `iduser` attendu par l'API est l'UID du COMPTE : `datausers` quand la
        // reponse le porte, sinon la ligne elle-meme.
        const uid = ligne?.datausers?.uid || ligne?.iduser || ligne?.uid || '';
        this.garantirOptionPersonnel(ligne, idstatutpersonnel);
        // un tick pour que select2 ait pris la nouvelle liste avant la valeur
        setTimeout(() => this.validationForm.patchValue({idstatutpersonnel, idroles, uid}));
    }

    /**
     * `auth/:save-statut-personnel` ne sert visiblement pas les agents qui ont
     * deja un compte : en modification l'option n'existe pas dans la liste et
     * select2 n'affiche rien. On l'ajoute alors depuis la ligne elle-meme.
     */
    private garantirOptionPersonnel(ligne: any, valeur: string): void {
        if (!valeur || this.dataUser.some((d: any) => d.value === valeur)) {
            return;
        }
        const label = (ligne?.name
            || `${ligne?.datapersonnel?.nom || ''} ${ligne?.datapersonnel?.prenom || ''}`).trim();
        if (!label) {
            return;
        }
        this.dataUser = [{
            label,
            emailAgent: ligne?.emailAgent || ligne?.datapersonnel?.emailAgent || '',
            idpersonnel: ligne?.datapersonnel?.uid || ligne?.idpersonnel || '',
            value: valeur,
        }, ...this.dataUser];
    }

    /**
     * `auth/:liste-des-comptes` ne nomme pas le statut du personnel de la meme
     * facon que `auth/:save-statut-personnel` : on essaie les emplacements
     * connus, puis on retombe sur l'agent (email / personnel) pour retrouver
     * l'option correspondante.
     */
    private resoudreStatutPersonnel(ligne: any): string {
        const candidats: string[] = [
            ligne?.datastatutpersonnel?.uid,
            ligne?.datausers?.datastatutpersonnel?.uid,
            ligne?.datausers?.idstatutpersonnel,
            ligne?.idstatutpersonnel,
            ligne?.uid,
        ].filter((v: any) => !!v);

        const connu = candidats.find((c) => this.dataUser.some((d: any) => d.value === c));
        if (connu) {
            return connu;
        }

        const email = (ligne?.emailAgent || ligne?.datapersonnel?.emailAgent || '').toLowerCase();
        const idpersonnel = ligne?.datapersonnel?.uid || ligne?.idpersonnel || '';
        const option = this.dataUser.find((d: any) =>
            (!!email && (d.emailAgent || '').toLowerCase() === email) ||
            (!!idpersonnel && d.idpersonnel === idpersonnel));

        return option?.value || candidats[0] || '';
    }

    /** Meme logique pour le role, avec un repli par libelle. */
    private resoudreRole(ligne: any): string {
        const candidats: string[] = [
            ligne?.datarole?.uid,
            ligne?.datausers?.dataroles?.uid,
            ligne?.datausers?.idroles,
            ligne?.idroles,
        ].filter((v: any) => !!v);

        const connu = candidats.find((c) => this.dataRole.some((d: any) => d.value === c));
        if (connu) {
            return connu;
        }

        const libelle = (ligne?.libelle_role
            || ligne?.datarole?.libelle_role
            || ligne?.datausers?.dataroles?.libelle_role || '').trim().toLowerCase();
        const option = this.dataRole.find((d: any) => (d.label || '').trim().toLowerCase() === libelle);

        return option?.value || candidats[0] || '';
    }

    showStatutPersonnel(idsociete: string = '', idservice: string = '', idstatutpersonnel: string = '', idpersonnel: string = '', idposte: string = '', idfonction: string = '') {
        this.loadingUser = true;
        this.dataUser = [];
        return this.httService.getData(`${environment.api_url}auth/:save-statut-personnel?idsociete=${idsociete}&idservice=${idservice}&idstatutpersonnel=${idstatutpersonnel}&idpersonnel=${idpersonnel}&idposte=${idposte}&idfonction=${idfonction}`, false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.loadingUser = false;
                if (res.body.status) {
                    this.dataUser = res.body.data.map((d: any) => {
                        return {
                            label: `${d.datapersonnel?.nom || ''} ${d.datapersonnel?.prenom || ''}`.trim(),
                            emailAgent: d.datapersonnel?.emailAgent,
                            idpersonnel: d.datapersonnel?.uid,
                            value: d.uid
                        }
                    });
                }
            })
            .catch((err) => {
                this.loadingUser = false;
            });

    }

    saveroles(idsociete: string = '', idrole: string = '') {
        this.loadingRole = true;
        this.dataRole = [];
        return this.httService.getData(`${environment.api_url}auth/:saveroles?idsociete=${idsociete}&idrole=${idrole}`, false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.loadingRole = false;
                if (res.body.status) {
                    this.dataRole = res.body.data.map((d: any) => {
                        return {
                            label: d.libelle_role,
                            value: d.uid
                        }
                    });
                }
            })
            .catch((err) => {
                this.loadingRole = false;
            });
    }

    submitForm() {
        this.errorTexte = '';
        this.validationForm.markAllAsTouched();
        if (!this.validationForm.valid) {
            return;
        }

        this.isloading = true;
        const email = this.dataUser.find((d: any) => d.value == this.validationForm.value.idstatutpersonnel)?.emailAgent
            || this.dataLigne?.emailAgent
            || this.dataLigne?.datapersonnel?.emailAgent
            || '';

        // Deux endpoints distincts : creation -> `auth/:register` ;
        // modification -> `auth/:modification-user-register`, qui attend
        // l'UID du compte dans `iduser`, sans `action` ni mot de passe.
        const url = this.modeModification
            ? `${environment.api_url}auth/:modification-user-register`
            : `${environment.api_url}auth/:register`;

        const payload: any = this.modeModification
            ? {
                "idsociete": this.users?.datasociete?.uid || this.users?.uidsociete,
                "iduser": this.validationForm.value.uid || '',
                "idstatutpersonnel": this.validationForm.value.idstatutpersonnel || '',
                "idroles": this.validationForm.value.idroles,
                "email": email,
            }
            : {
                "action": 1,
                "idsociete": this.users?.datasociete?.uid || this.users?.uidsociete,
                "idstatutpersonnel": this.validationForm.value.idstatutpersonnel || '',
                "idroles": this.validationForm.value.idroles,
                "password": this.validationForm.value.password,
                "email": email,
            };

        this.httService.postData(url, payload, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                if (res.body.status) {
                    this.dataLigne = {};
                    this.validationForm.reset({});
                    this.closeModal(true);
                    Swal.fire({
                        title: res?.body?.message,
                        icon: 'success',
                        confirmButtonText: 'OK'
                    })
                } else {
                    this.errorTexte = res?.body?.message || "Une erreur est survenue !";
                }
            })
            .catch((err) => {
                this.isloading = false;
                this.errorTexte = err?.error?.err?.message || "Une erreur est survenue !";
            });
    }

    closeModal(e?: boolean) {
        this.modalOpen.emit(e || false);
    }

    togglePasswordVisibility() {
        this.showPassword = !this.showPassword;
    }

    toggleConfirmPasswordVisibility() {
        this.showConfirmPassword = !this.showConfirmPassword;
    }
}