import {Directive, ElementRef, HostListener, Optional, Self} from '@angular/core';
import {Select2} from 'ng-select2-component';

/**
 * Corrige l'elargissement du panneau select2 ouvert en overlay.
 *
 * La librairie pose la largeur du panneau (`cdkConnectedOverlayMinWidth`)
 * depuis une mesure du champ faite a l'initialisation, puis la recalcule
 * seulement 100 ms apres l'ouverture (`setTimeout` interne). Quand la mise en
 * page a bouge entre-temps, la liste s'ouvre a l'ancienne largeur et s'etend
 * d'un coup. On re-mesure le champ juste avant l'ouverture : la largeur est
 * alors correcte des la premiere image.
 */
@Directive({
    selector: 'select2[overlay]',
    standalone: true,
})
export class Select2OverlayWidthDirective {

    constructor(@Optional() @Self() private select2: Select2,
                private host: ElementRef<HTMLElement>) {
    }

    @HostListener('mousedown')
    @HostListener('focusin')
    remesurer(): void {
        // `triggerRect()` lit le champ ; sans vue initialisee elle leverait
        if (!this.select2 || !(this.select2 as any).selectionElement) {
            return;
        }
        this.select2.triggerRect();
    }
}
