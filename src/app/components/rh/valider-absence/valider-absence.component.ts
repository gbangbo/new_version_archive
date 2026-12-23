import {AfterViewInit, Component, ElementRef, HostListener, OnInit, ViewChild} from '@angular/core';
import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import moment from "moment";
import {NzInputModule} from "ng-zorro-antd/input";
import {NzIconModule} from "ng-zorro-antd/icon";
import {NzTagModule} from "ng-zorro-antd/tag";
import {NzSelectModule} from "ng-zorro-antd/select";
import {NzTooltipDirective} from 'ng-zorro-antd/tooltip';
import {NzMessageService} from 'ng-zorro-antd/message';
import Swal from 'sweetalert2';
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import {DetailModalComponent} from "../absence/detail-modal/detail-modal.component";


interface RowData {
    uid: string;
    type_absence: string;
    periode: string;
    motif_absence: string;
    color: string;
    nbreJourRestant: string;
    lib_agent_absence: string;
    lib_agent_remplacant: string;
    isEnable: boolean;
    // Vide quand la demande peut être validée ; sinon la phrase de l'infobulle.
    raisonBlocage: string;
    validable: boolean;
    // Vrai quand le motif dépasse les deux lignes affichées : le bouton « Détail » apparaît.
    motifTronque: boolean;
    // État de la demande, qui donne sa couleur à la pastille de durée.
    joursEtat: 'inconnu' | 'termine' | 'normal';
    // Repris du popup de détail, commun avec l'écran `rh/absence`.
    statut_absence_lib: string;
    statut_absence_color: string;
    // champs bruts pour le payload API
    _date_debut: string;
    _date_fin: string;
    _date_reprise?: string;
    _annee_absence?: string;
    _idagent: string;
    _idremplacant: string;
    _idtype: string;
    // état UI
    _processing?: boolean;
    data_agent_absence?: any;
    data_remplacant_absence?: any;
    datatype_absence?: any;
}


@Component({
    selector: 'app-valider-absence',
    imports: [
        CommonModule,
        CardComponent,
        NzInputModule,
        NzIconModule,
        NzTagModule,
        NzSelectModule,
        NzTooltipDirective,
        FormsModule,
        FeatherIconComponent,
        DetailModalComponent,
    ],
    templateUrl: './valider-absence.component.html',
    styleUrl: './valider-absence.component.scss',
    providers: [NzMessageService],
})
export class ValiderAbsenceComponent implements OnInit, AfterViewInit {

    private users: any = [];
    isloading = false;
    searchValue = '';

    // Popup de détail (lecture seule), partagé avec l'écran `rh/absence`.
    detailOpen: boolean = false;
    detailLigne: any = {};

    /**
     * Au-delà de ce nombre de caractères, le motif ne tient plus dans les deux
     * lignes affichées par la cellule (colonne de 190 px, police 12 px).
     * Approximation volontaire : mesurer chaque cellule imposerait un
     * ResizeObserver par ligne pour un bouton qui ne gêne pas s'il apparaît tôt.
     */
    private static readonly MOTIF_DEUX_LIGNES = 55;

    ouvrirDetail(row: any) {
        this.detailLigne = row || {};
        this.detailOpen = true;
    }

    fermerDetail() {
        this.detailOpen = false;
        this.detailLigne = {};
    }

    filteredData: RowData[] = [];
    private dataBenef: RowData[] = [];

    // ── Tri ───────────────────────────────────────────────────
    // ══ Pagination ══════════════════════════════════════════════════════
    // Côté client : l'API renvoie la liste entière des types d'absence, qui
    // tient en mémoire. La présentation reste celle de `mes-documents`, pour
    // que les deux écrans se manipulent pareil.
    pageIndex = 1;
    pageSize = 10;
    readonly taillesPage = [10, 20, 50, 100];

    /**
     * Les lignes de la page courante.
     *
     * Un CHAMP, jamais un getter : un getter recréerait le tableau à chaque
     * détection de changement, Angular reconstruirait les lignes et les clics
     * sur les boutons d'action se perdraient.
     */
    rowsPage: RowData[] = [];

    get total(): number {
        return this.filteredData.length;
    }

    get nbPages(): number {
        return Math.max(1, Math.ceil(this.total / Math.max(this.pageSize, 1)));
    }

    private majPage(): void {
        const pages = this.nbPages;
        if (this.pageIndex > pages) {
            this.pageIndex = pages;
        }
        const debut = (this.pageIndex - 1) * this.pageSize;
        this.rowsPage = this.filteredData.slice(debut, debut + this.pageSize);
        setTimeout(() => this.syncHScroll());
    }

    allerPage(page: number): void {
        const cible = Math.min(Math.max(page || 1, 1), this.nbPages);
        if (cible === this.pageIndex) {
            return;
        }
        this.pageIndex = cible;
        this.majPage();
    }

    changerTaille(taille: number): void {
        if (!taille || taille === this.pageSize) {
            return;
        }
        this.pageSize = taille;
        this.pageIndex = 1;
        this.majPage();
    }

    // ══ Ascenseur horizontal personnalisé ═══════════════════════════════
    // La barre native est masquée par la feuille de style : celle-ci reste
    // visible en permanence, sinon on ne devine pas qu'il reste des colonnes
    // à droite. Même implémentation que `mes-documents`.
    @ViewChild('tableWrap') tableWrap?: ElementRef<HTMLDivElement>;
    @ViewChild('hBar') hBar?: ElementRef<HTMLDivElement>;
    hScrollVisible = false;
    hScrollMore = false;
    thumbWidth = 0;
    thumbLeft = 0;
    private dragging = false;
    private dragStartX = 0;
    private dragStartScroll = 0;

    ngAfterViewInit(): void {
        setTimeout(() => this.syncHScroll());
    }

    @HostListener('window:resize')
    syncHScroll(): void {
        const el = this.tableWrap?.nativeElement;
        if (!el) {
            return;
        }
        const maxScroll = el.scrollWidth - el.clientWidth;
        this.hScrollVisible = maxScroll > 2;
        this.hScrollMore = el.scrollLeft < maxScroll - 2;

        const barEl = this.hBar?.nativeElement;
        if (this.hScrollVisible && !barEl) {
            // la barre vient d'apparaître : on recalcule une fois qu'elle est rendue
            setTimeout(() => this.syncHScroll());
        }

        const track = barEl?.clientWidth || el.clientWidth;
        this.thumbWidth = Math.max(40, Math.round(track * (el.clientWidth / el.scrollWidth)));
        const maxX = track - this.thumbWidth;
        this.thumbLeft = maxScroll > 0 ? Math.round((el.scrollLeft / maxScroll) * maxX) : 0;
    }

    onBarPointerDown(ev: PointerEvent): void {
        const el = this.tableWrap?.nativeElement;
        const bar = this.hBar?.nativeElement;
        if (!el || !bar) {
            return;
        }
        const maxScroll = el.scrollWidth - el.clientWidth;
        const rect = bar.getBoundingClientRect();
        const maxX = rect.width - this.thumbWidth;
        const pointerX = ev.clientX - rect.left;

        // clic hors du pouce : on saute directement à cette position
        if (pointerX < this.thumbLeft || pointerX > this.thumbLeft + this.thumbWidth) {
            const x = Math.min(Math.max(pointerX - this.thumbWidth / 2, 0), maxX);
            el.scrollLeft = maxX > 0 ? (x / maxX) * maxScroll : 0;
        }

        this.dragging = true;
        this.dragStartX = ev.clientX;
        this.dragStartScroll = el.scrollLeft;
        ev.preventDefault();
        this.syncHScroll();
    }

    @HostListener('document:pointermove', ['$event'])
    onBarPointerMove(ev: PointerEvent): void {
        if (!this.dragging) {
            return;
        }
        const el = this.tableWrap?.nativeElement;
        const bar = this.hBar?.nativeElement;
        if (!el || !bar) {
            return;
        }
        const maxScroll = el.scrollWidth - el.clientWidth;
        const maxX = bar.clientWidth - this.thumbWidth;
        const dx = ev.clientX - this.dragStartX;
        el.scrollLeft = this.dragStartScroll + (maxX > 0 ? dx * (maxScroll / maxX) : 0);
    }

    @HostListener('document:pointerup')
    @HostListener('document:pointercancel')
    onBarPointerUp(): void {
        this.dragging = false;
    }

    constructor(
        private autor: Authorization,
        private httService: HttpService,
        private msg: NzMessageService,
    ) {
    }


    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        console.log(this.users)
        this.loadData(this.users?.datasociete?.uid, '', '', '', '0', '');
    }


    // ── Chargement ────────────────────────────────────────────
    private loadData(idsociete: string = '', idautorisation_absence: string = '', idtype_absence: string = '', idagent_en_absence: string = '', statut_absence: string = '', actifs_only: string = ''): void {

        this.isloading = true;
        this.dataBenef = [];
        this.filteredData = [];

        this.httService.getData(
            `${environment.api_url}auth/:save-autorisation-absence?idsociete=${idsociete}&idautorisation_absence=${idautorisation_absence}&idtype_absence=${idtype_absence}&idagent_en_absence=${idagent_en_absence}&statut_absence=${statut_absence}&actifs_only=${actifs_only}`,
            false,
            this.users?.access_token || ''
        )
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                if (res.body.status) {
                    console.log("res.body.data ==", res.body.data)
                    this.dataBenef = res.body.data.map((e: any) => {
                        // `date_fin` est devenue facultative côté API : sans elle,
                        // ni période fermée ni décompte (`moment(null)` = « Invalid date »).
                        const debut = moment(e?.date_debut);
                        const fin = e?.date_fin ? moment(e.date_fin) : null;
                        const reprise = e?.date_reprise ? moment(e.date_reprise) : null;
                        const nbJ = fin ? fin.diff(debut, 'days') + 1 : null;
                        // Une période déjà échue ne se valide plus : la phrase sert
                        // d'infobulle sur le bouton, qui reste cliquable pour la porter.
                        const raisonBlocage = nbJ !== null && nbJ <= 0
                            ? "Période échue : l'absence ne peut plus être validée."
                            : '';
                        return {
                            ...e,
                            // champs d'affichage
                            type_absence: e?.datatype_absence?.type_absence ?? '',
                            lib_agent_absence: `${e?.data_agent_absence?.datapersonnel?.nom ?? ''} ${e?.data_agent_absence?.datapersonnel?.prenom ?? ''}`.trim(),
                            lib_agent_remplacant: `${e?.data_remplacant_absence?.datapersonnel?.nom ?? ''} ${e?.data_remplacant_absence?.datapersonnel?.prenom ?? ''}`.trim(),
                            date_debut: debut.format('DD-MM-YYYY'),
                            date_fin: fin ? fin.format('DD-MM-YYYY') : '',
                            date_reprise: reprise ? reprise.format('DD-MM-YYYY') : '',
                            periode: fin
                                ? `${debut.format('DD-MM-YYYY')} au ${fin.format('DD-MM-YYYY')}`
                                : `à partir du ${debut.format('DD-MM-YYYY')}`,
                            // Libellé court : la colonne Durée est étroite, et
                            // l'en-tête dit déjà qu'il s'agit d'une durée.
                            nbreJourRestant: nbJ === null
                                ? 'Non fixée'
                                : `${nbJ < 0 ? 'Terminé' : nbJ} jour${nbJ > 1 ? 's' : ''}`,
                            color: nbJ !== null && nbJ <= 0 ? '#f50' : '#87d068',
                            isEnable: !!raisonBlocage,
                            raisonBlocage,
                            validable: !raisonBlocage,
                            motifTronque: `${e?.motif_absence || ''}`.length > ValiderAbsenceComponent.MOTIF_DEUX_LIGNES,
                            joursEtat: nbJ === null ? 'inconnu' : (nbJ <= 0 ? 'termine' : 'normal'),
                            // L'écran ne liste que les demandes en instruction : le popup
                            // de détail, partagé avec `rh/absence`, attend ces deux champs.
                            statut_absence_lib: 'En cours',
                            statut_absence_color: '#faad14',
                            // champs bruts pour le payload (avant écrasement)
                            _date_debut: e?.date_debut,
                            _date_fin: e?.date_fin,
                            _date_reprise: e?.date_reprise,
                            _annee_absence: e?.annee_absence,
                            _idagent: e?.data_agent_absence?.uid ?? e?.idagent_en_absence ?? '',
                            _idremplacant: e?.data_remplacant_absence?.uid ?? e?.idremplacant_absence ?? '',
                            _idtype: e?.datatype_absence?.uid ?? e?.idtype_absence ?? '',
                            _processing: false,
                            uid: e?.uid || e?.id,
                        } as RowData;
                    });

                    this.filteredData = [...this.dataBenef];
                    this.pageIndex = 1;
                    this.majPage();
                }
            })
            .catch(() => {
                this.isloading = false;
            });
    }

    onSearch(value: string): void {
        const val = value.trim().toLowerCase();
        this.filteredData = val
            ? this.dataBenef.filter(row =>
                Object.values(row).some(v => String(v).toLowerCase().includes(val))
            )
            : [...this.dataBenef];
        this.pageIndex = 1;
        this.majPage();
    }

    getInitials(fullName: string): string {
        if (!fullName?.trim()) return '?';
        const parts = fullName.trim().split(/\s+/);
        return parts.length >= 2
            ? (parts[0][0] + parts[1][0]).toUpperCase()
            : parts[0][0].toUpperCase();
    }


    // ── Actions API ───────────────────────────────────────────

    valider(row: RowData): void {
        // Garde défensive : le bouton est déjà grisé, mais rien ne doit lancer
        // la validation d'une demande figée.
        if (row?.raisonBlocage) return;
        Swal.fire({
            title: 'Confirmer la validation',
            html: `Voulez-vous valider l'absence de <strong>${row.lib_agent_absence}</strong> ?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Oui, valider',
            cancelButtonText: 'Annuler',
            confirmButtonColor: '#16a34a',
            cancelButtonColor: '#94a3b8',
            reverseButtons: true,
        }).then(result => {
            if (result.isConfirmed) this.doAction(row, 4);
        });
    }

    rejeter(row: RowData): void {
        Swal.fire({
            title: 'Motif du rejet',
            html: `Saisissez le motif de rejet de l'absence de <strong>${row.lib_agent_absence}</strong>`,
            icon: 'warning',
            input: 'textarea',
            inputPlaceholder: 'Motif du rejet...',
            inputAttributes: {rows: '4', style: 'resize:none; font-size:13px;'},
            showCancelButton: true,
            confirmButtonText: 'Rejeter',
            cancelButtonText: 'Annuler',
            confirmButtonColor: '#dc2626',
            cancelButtonColor: '#94a3b8',
            reverseButtons: true,
            inputValidator: (value) => {
                if (!value?.trim()) return 'Le motif est obligatoire.';
                return null;
            },
        }).then(result => {
            if (result.isConfirmed) this.doAction(row, 5, result.value.trim());
        });
    }

    private doAction(row: RowData, action: 4 | 5, motifRejet?: string): void {
        if (row._processing) return;

        row._processing = true;
        const payload = {
            "action": action,
            "idsociete": this.users?.datasociete?.uid ?? '',
            "idautorisation_absence": row.uid,
            "agent_en_absence": row?.data_agent_absence?.datapersonnel?.uid,
            "remplacant_absence": row?.data_remplacant_absence?.datapersonnel?.uid,
            "type_absence": row.datatype_absence.uid,
            "motif_absence": row.motif_absence,
            "date_debut": row._date_debut,
            // Le serveur reçoit l'enregistrement entier : sans ces deux champs,
            // valider une absence effacerait la date de reprise calculée.
            "date_fin": row._date_fin || '',
            "date_reprise": row._date_reprise || '',
            "annee_absence": row._annee_absence || ''
        }

        console.log("payload 1 =   ", payload)
        this.httService
            .postData(
                `${environment.api_url}auth/:save-autorisation-absence`,
                payload,
                this.users?.access_token || ''
            )
            .toPromise()
            .then((res: any) => {
                row._processing = false;
                console.log("====", res?.body)
                if (res?.body?.status) {
                    const label = action === 4 ? 'validée' : 'rejetée';
                    Swal.fire({
                        title: action === 4 ? 'Absence validée' : 'Absence rejetée',
                        html: `L'absence de <strong>${row.lib_agent_absence}</strong> a été ${label} avec succès.`,
                        icon: 'success',
                        confirmButtonText: 'OK',
                        confirmButtonColor: '#16a34a',
                    });
                    this.loadData(this.users?.datasociete?.uid, '', '', '', '0', '');
                } else {
                    Swal.fire({
                        title: 'Erreur',
                        text: res?.body?.message || 'Une erreur est survenue.',
                        icon: 'error',
                        confirmButtonText: 'OK',
                        confirmButtonColor: '#dc2626',
                    });
                }
            })
            .catch(() => {
                row._processing = false;
                Swal.fire({
                    title: 'Erreur',
                    text: 'Erreur de connexion au serveur.',
                    icon: 'error',
                    confirmButtonText: 'OK',
                    confirmButtonColor: '#dc2626',
                });
            });
    }
}
