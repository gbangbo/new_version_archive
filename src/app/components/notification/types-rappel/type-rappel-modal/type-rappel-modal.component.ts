import {Component, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges} from '@angular/core';
import {CommonModule} from "@angular/common";
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import Swal from "sweetalert2";

import {Authorization} from "../../../../protect/authorization.service";
import {HttpService} from "../../../../core/http.service";
import {environment} from "../../../../../environments/environment";
import {ACTION_CREER, ACTION_MODIFIER, champ, EP_TYPES_RAPPEL} from "../../shared/notification-api";

/**
 * Création / modification d'un type de rappel (`api/:io-types-rappel`).
 * Le schéma ne porte que `code_type_rappel` et `lib_type_rappel`.
 */
@Component({
    selector: 'app-type-rappel-modal',
    imports: [CommonModule, FormsModule, ReactiveFormsModule],
    templateUrl: './type-rappel-modal.component.html',
    styleUrl: '../../shared/popup.scss',
})
export class TypeRappelModalComponent implements OnChanges {
    @Output() modalOpen = new EventEmitter<boolean>();
    @Input() dataLigne: any;

    validationForm = new FormGroup({
        code_type_rappel: new FormControl('', Validators.required),
        lib_type_rappel: new FormControl('', Validators.required),
        uid: new FormControl(''),
    });

    isloading: boolean = false;
    errorTexte: string = '';
    users: any = [];

    @HostListener('document:keydown.escape')
    handleEscKey() {
        this.closeModal();
    }

    constructor(private autor: Authorization, private httService: HttpService) {
        this.users = this.autor.getInfosUsers();
    }

    ngOnChanges(changes: SimpleChanges) {
        const ligne = changes['dataLigne']?.currentValue;
        if (!ligne || !Object.keys(ligne).length) {
            return;
        }
        this.validationForm.patchValue({
            uid: ligne?.uid || '',
            code_type_rappel: champ(ligne, ['code_type_rappel', 'code']),
            lib_type_rappel: champ(ligne, ['lib_type_rappel', 'libelle_type_rappel', 'libelle']),
        });
    }

    submitForm() {
        this.errorTexte = '';
        this.validationForm.markAllAsTouched();
        if (!this.validationForm.valid) {
            return;
        }

        this.isloading = true;
        const payload = {
            action: this.validationForm.value.uid ? ACTION_MODIFIER : ACTION_CREER,
            uid: this.validationForm.value.uid || '',
            code_type_rappel: this.validationForm.value.code_type_rappel,
            lib_type_rappel: this.validationForm.value.lib_type_rappel,
        };

        this.httService.postData(`${environment.api_url}${EP_TYPES_RAPPEL}`, payload, this.users?.access_token || '')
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
