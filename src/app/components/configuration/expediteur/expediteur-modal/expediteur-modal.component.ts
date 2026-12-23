import {Component, EventEmitter, HostListener, Input, Output, SimpleChanges} from '@angular/core';
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import {CommonModule} from "@angular/common";
import Swal from "sweetalert2";

import {environment} from "../../../../../environments/environment";
import {Authorization} from "../../../../protect/authorization.service";
import {HttpService} from "../../../../core/http.service";

/**
 * Création / modification d'un expéditeur de courrier.
 * `POST api/:expediteur-save` — action 1 pour créer, 2 pour modifier.
 * Seul le nom est exigé par le serveur ; le courriel et le contact sont
 * facultatifs, mais le courriel est contrôlé s'il est saisi.
 */
@Component({
    selector: 'app-expediteur-modal',
    imports: [CommonModule, FormsModule, ReactiveFormsModule],
    templateUrl: './expediteur-modal.component.html',
    styleUrl: './expediteur-modal.component.scss',
})
export class ExpediteurModalComponent {

    @Output() modalOpen = new EventEmitter<boolean>();
    @Input() dataLigne: any;

    public validationForm = new FormGroup({
        nom_expediteur: new FormControl('', Validators.required),
        email_expediteur: new FormControl('', Validators.email),
        contact_expediteur: new FormControl(''),
        uid: new FormControl(''),
    });

    errorTexte = '';
    isloading = false;
    users: any = [];

    get estEdition(): boolean {
        return !!this.validationForm.value.uid;
    }

    @HostListener('document:keydown.escape')
    handleEscKey() {
        if (!this.isloading) this.closeModal();
    }

    constructor(private autor: Authorization, private httService: HttpService) {
        this.users = this.autor.getInfosUsers();
    }

    ngOnChanges(changes: SimpleChanges) {
        const row = changes['dataLigne']?.currentValue;
        if (!row) return;

        this.errorTexte = '';
        this.validationForm.patchValue({
            uid: row?.uid || '',
            nom_expediteur: row?.nom_expediteur || '',
            email_expediteur: row?.email_expediteur || '',
            contact_expediteur: row?.contact_expediteur || '',
        });
    }

    submitForm() {
        this.errorTexte = '';
        this.validationForm.markAllAsTouched();
        if (!this.validationForm.valid) return;

        this.isloading = true;
        const v: any = this.validationForm.value;
        const payload = {
            "action": v.uid ? 2 : 1,
            "idexpediteur": v.uid || '',
            "idsociete": this.users?.datasociete?.uid ?? '',
            "nom_expediteur": `${v.nom_expediteur || ''}`.trim(),
            "email_expediteur": `${v.email_expediteur || ''}`.trim(),
            "contact_expediteur": `${v.contact_expediteur || ''}`.trim(),
        };

        this.httService.postData(
            `${environment.api_url}api/:expediteur-save`,
            payload,
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.isloading = false;
                if (res?.body?.status || res?.body?.success) {
                    this.closeModal(true);
                    Swal.fire({
                        title: res?.body?.message || (v.uid ? 'Expéditeur modifié' : 'Expéditeur créé'),
                        icon: 'success',
                        confirmButtonText: 'OK',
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
