import {Component, EventEmitter, HostListener, Input, Output} from '@angular/core';
import {CommonModule} from "@angular/common";
import {NzTagModule} from "ng-zorro-antd/tag";

/**
 * Détail d'une autorisation d'absence, en lecture seule.
 *
 * Le tableau tronque le motif à deux lignes pour garder des lignes régulières ;
 * ce popup est la sortie de secours qui montre le texte entier et tout le reste
 * de la demande. Il n'enregistre rien : il s'ouvre aussi sur une demande figée.
 */
@Component({
    selector: 'app-absence-detail-modal',
    imports: [CommonModule, NzTagModule],
    templateUrl: './detail-modal.component.html',
    styleUrl: './detail-modal.component.scss',
})
export class DetailModalComponent {
    @Output() modalOpen = new EventEmitter<boolean>();
    @Input() dataLigne: any = {};

    @HostListener('document:keydown.escape', ['$event'])
    handleEscKey() {
        this.closeModal();
    }

    closeModal() {
        this.modalOpen.emit(false);
    }

    /** Initiales affichées dans la pastille, comme dans la liste. */
    getInitials(nom: string): string {
        if (!nom) return '—';
        return nom.trim().split(/\s+/).slice(0, 2)
            .map((m: string) => m.charAt(0).toUpperCase()).join('');
    }
}
