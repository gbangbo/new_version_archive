import {AfterViewInit, Component, ElementRef, HostListener, OnInit, ViewChild} from '@angular/core';
import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import moment from "moment";
// Sans ce chargement, `moment.locale('fr')` reste sans effet : les noms de mois
// et de jours sortiraient en anglais dans le calendrier.
import "moment/locale/fr";
import {NzInputModule} from "ng-zorro-antd/input";
import {NzIconModule} from "ng-zorro-antd/icon";
import {NzSelectModule} from "ng-zorro-antd/select";
import {NzTooltipDirective} from 'ng-zorro-antd/tooltip';
import Swal from 'sweetalert2';
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import {PlanificationModalComponent} from "./add-modal/add-modal.component";
import {ConsommerModalComponent} from "./consommer-modal/consommer-modal.component";

/** Une planification, telle que l'écran l'affiche. */
interface RowData {
    uid: string;
    lib_agent_absence: string;
    lib_agent_remplacant: string;
    type_absence: string;
    periode: string;
    duree: string;
    joursEtat: 'inconnu' | 'termine' | 'normal';
    absence_year_at: string;
    statut_absence: number;
    statut_lib: string;
    statut_color: string;
    // Bornes réelles, pour le calendrier et pour le popup.
    _debut: string;          // 'YYYY-MM-DD'
    _fin: string;            // 'YYYY-MM-DD'
    _idagent: string;
    _idremplacant: string;
    _idtype: string;
    _processing?: boolean;
}

/** Une case du calendrier : un jour, pour un agent. */
interface CaseJour {
    num: number;
    weekend: boolean;
    horsMois: boolean;
    aujourdhui: boolean;
    plan?: RowData;
    couleur?: Teinte;
    debutSegment: boolean;
    finSegment: boolean;
}

/** Une ligne du calendrier : un agent et ses 35 à 42 cases. */
interface LigneCalendrier {
    idagent: string;
    nom: string;
    joursMois: number;
    cases: CaseJour[];
}

interface Teinte {
    fond: string;
    texte: string;
    bord: string;
    icone: string;
}

/**
 * ══ PLANIFICATION DES ABSENCES ══════════════════════════════════════════════
 *
 * Deux vues sur la même donnée (`auth/:save-planning-absence`) :
 *   - un calendrier mensuel, une ligne par agent, une case par jour ;
 *   - la liste, qui reste le seul endroit où l'on modifie et supprime.
 *
 * L'API filtre par année : c'est le mois affiché qui décide de l'année chargée,
 * et changer d'année relance l'appel.
 */
@Component({
    selector: 'app-planification',
    imports: [
        CommonModule,
        CardComponent,
        NzInputModule,
        NzIconModule,
        NzSelectModule,
        NzTooltipDirective,
        FormsModule,
        FeatherIconComponent,
        PlanificationModalComponent,
        ConsommerModalComponent,
    ],
    templateUrl: './planification.component.html',
    styleUrl: './planification.component.scss',
})
export class PlanificationComponent implements OnInit, AfterViewInit {

    private users: any = [];
    isloading = false;
    searchValue = '';

    /**
     * Recherche propre à la colonne des agents : avec une centaine de lignes,
     * retrouver quelqu'un au défilement est long. Elle ne touche pas la liste.
     */
    rechercheAgent = '';

    filtrerAgents(valeur: string): void {
        this.rechercheAgent = valeur || '';
        this.construireCalendrier();
    }

    vue: 'calendrier' | 'liste' = 'calendrier';

    modalOpen = false;
    dataLigne: any = {};

    // ── Données ──────────────────────────────────────────────
    filteredData: RowData[] = [];
    private dataBenef: RowData[] = [];

    /** Tous les agents de la société : une ligne de calendrier chacun. */
    private agents: { uid: string; nom: string }[] = [];

    // ── Statut ───────────────────────────────────────────────
    // `statut_absence` ne dit pas si la période est « confirmée » : il dit si la
    // planification a déjà été CONSOMMÉE, c'est-à-dire reportée dans les absences
    // (`auth/:save-autorisation-absence`). La transition ne se fait qu'une fois.
    readonly statutMap: { [k: string]: { lib: string; color: string } } = {
        '0': {lib: 'À consommer', color: '#faad14'},
        '1': {lib: 'Consommée', color: '#87d068'},
    };

    // ══ Calendrier ══════════════════════════════════════════════════════
    /** Premier jour du mois affiché. */
    mois = moment().startOf('month');
    semaines: { num: number; nb: number; mois: string }[] = [];
    jours: { date: string; num: number; weekend: boolean; horsMois: boolean; aujourdhui: boolean; dow: string }[] = [];
    lignes: LigneCalendrier[] = [];
    /** Les types présents dans le mois, pour la légende. */
    legende: { libelle: string; couleur: Teinte }[] = [];

    /**
     * Palette des types d'absence. La couleur est attribuée dans l'ordre
     * d'apparition des types : deux types gardent donc la même teinte tant
     * que la liste ne change pas.
     */
    private static readonly PALETTE: Teinte[] = [
        {fond: '#FEF3C7', texte: '#B45309', bord: '#FDE68A', icone: 'fa-sun'},
        {fond: '#DBEAFE', texte: '#1D4ED8', bord: '#BFDBFE', icone: 'fa-plane'},
        {fond: '#DCFCE7', texte: '#15803D', bord: '#BBF7D0', icone: 'fa-briefcase'},
        {fond: '#FCE7F3', texte: '#BE185D', bord: '#FBCFE8', icone: 'fa-graduation-cap'},
        {fond: '#EDE9FE', texte: '#6D28D9', bord: '#DDD6FE', icone: 'fa-laptop'},
        {fond: '#FFE4E6', texte: '#BE123C', bord: '#FECDD3', icone: 'fa-heart-pulse'},
        {fond: '#CFFAFE', texte: '#0E7490', bord: '#A5F3FC', icone: 'fa-baby'},
        {fond: '#FFEDD5', texte: '#C2410C', bord: '#FED7AA', icone: 'fa-clock'},
    ];
    private teintes = new Map<string, Teinte>();

    get libelleMois(): string {
        return this.mois.format('MMMM YYYY');
    }

    get annee(): string {
        return this.mois.format('YYYY');
    }

    /** Largeur de la grille : colonne des noms + une colonne par jour. */
    get gridCols(): string {
        return `var(--cal-nom) repeat(${this.jours.length}, var(--cal-case))`;
    }

    moisPrecedent(): void {
        this.allerAuMois(this.mois.clone().subtract(1, 'month'));
    }

    moisSuivant(): void {
        this.allerAuMois(this.mois.clone().add(1, 'month'));
    }

    aujourdhui(): void {
        this.allerAuMois(moment().startOf('month'));
    }

    private allerAuMois(cible: moment.Moment): void {
        const changeAnnee = cible.year() !== this.mois.year();
        this.mois = cible.startOf('month');
        if (changeAnnee) {
            // L'API filtre par année : il faut recharger avant de redessiner.
            this.loadData();
            return;
        }
        this.construireCalendrier();
    }

    // ══ Pagination (vue liste) ══════════════════════════════════════════
    pageIndex = 1;
    pageSize = 10;
    readonly taillesPage = [10, 20, 50, 100];

    /** Les lignes de la page courante. Un CHAMP, jamais un getter. */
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
        if (cible === this.pageIndex) return;
        this.pageIndex = cible;
        this.majPage();
    }

    changerTaille(taille: number): void {
        if (!taille || taille === this.pageSize) return;
        this.pageSize = taille;
        this.pageIndex = 1;
        this.majPage();
    }

    changerVue(v: 'calendrier' | 'liste'): void {
        this.vue = v;
        setTimeout(() => this.syncHScroll());
    }

    // ══ Ascenseur horizontal personnalisé (vue liste) ═══════════════════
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
            this.hScrollVisible = false;
            return;
        }
        const maxScroll = el.scrollWidth - el.clientWidth;
        this.hScrollVisible = maxScroll > 2;
        this.hScrollMore = el.scrollLeft < maxScroll - 2;

        const barEl = this.hBar?.nativeElement;
        if (this.hScrollVisible && !barEl) {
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
        if (!el || !bar) return;
        const maxScroll = el.scrollWidth - el.clientWidth;
        const rect = bar.getBoundingClientRect();
        const maxX = rect.width - this.thumbWidth;
        const pointerX = ev.clientX - rect.left;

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
        if (!this.dragging) return;
        const el = this.tableWrap?.nativeElement;
        const bar = this.hBar?.nativeElement;
        if (!el || !bar) return;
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
    ) {
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        moment.locale('fr');
        this.chargerAgents();
        this.loadData();
    }

    /**
     * La liste des comptes donne les lignes du calendrier. Elle est chargée en
     * parallèle des planifications : la grille se redessine dès qu'elle arrive.
     */
    private chargerAgents(): void {
        this.httService.getData(
            `${environment.api_url}auth/:liste-des-comptes?idsociete=${this.users?.datasociete?.uid || ''}&idpersonnel=`,
            false,
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                if (res?.body?.status || res?.body?.success) {
                    this.agents = (res.body.data || [])
                        .map((e: any) => ({
                            uid: e?.uid || e?.id || '',
                            nom: `${e?.datapersonnel?.nom || ''} ${e?.datapersonnel?.prenom || ''}`.trim(),
                        }))
                        .filter((a: any) => a.uid && a.nom);
                    this.construireCalendrier();
                }
            })
            .catch(() => {
            });
    }

    // ── Chargement ────────────────────────────────────────────

    loadData(): void {
        this.isloading = true;
        this.dataBenef = [];
        this.filteredData = [];
        this.rowsPage = [];

        const params = [
            `uid_societe=${encodeURIComponent(this.users?.datasociete?.uid || '')}`,
            `uid_agent=`,
            `year=${encodeURIComponent(this.annee)}`,
        ].join('&');

        this.httService.getData(
            `${environment.api_url}auth/:save-planning-absence?${params}`,
            false,
            this.users?.access_token || ''
        )
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                if (res?.body?.status || res?.body?.success) {
                    const liste = Array.isArray(res.body.data) ? res.body.data : [];
                    this.dataBenef = liste.map((e: any) => this.mapLigne(e));
                    this.filteredData = [...this.dataBenef];
                    this.pageIndex = 1;
                    this.majPage();
                    this.construireCalendrier();
                } else {
                    this.construireCalendrier();
                }
            })
            .catch(() => {
                this.isloading = false;
                this.construireCalendrier();
            });
    }

    /**
     * Le serveur n'ayant pas une forme unique pour les blocs liés (selon qu'il
     * renvoie l'objet ou seulement l'uid), chaque champ est lu dans plusieurs
     * emplacements possibles plutôt que de supposer un seul.
     */
    private mapLigne(e: any): RowData {
        const debut = e?.date_start ? moment(e.date_start) : null;
        const fin = e?.date_end ? moment(e.date_end) : null;
        const nbJ = debut && fin ? fin.diff(debut, 'days') + 1 : null;
        const nbJours = e?.nombre_jour != null ? Number(e.nombre_jour) : nbJ;
        const statut = Number(e?.statut_absence ?? 0);

        return {
            ...e,
            uid: e?.uid || e?.id || '',
            lib_agent_absence: this.nomDe(e?.data_agent_absence ?? e?.dataagent_en_absence ?? e?.agent_en_absence),
            lib_agent_remplacant: this.nomDe(e?.data_remplacant_absence ?? e?.dataremplacant_absence ?? e?.remplacant_absence),
            type_absence: this.libelleType(e),
            periode: debut && fin
                ? `${debut.format('DD-MM-YYYY')} au ${fin.format('DD-MM-YYYY')}`
                : (debut ? `à partir du ${debut.format('DD-MM-YYYY')}` : '—'),
            // `nombre_jour` est calculé par le serveur : il fait foi sur notre écart de dates.
            duree: nbJours === null ? 'Non fixée' : `${nbJours} jour${nbJours > 1 ? 's' : ''}`,
            joursEtat: nbJ === null ? 'inconnu' : (fin!.isBefore(moment(), 'day') ? 'termine' : 'normal'),
            absence_year_at: `${e?.absence_year_at ?? (debut ? debut.format('YYYY') : '')}`,
            statut_absence: statut,
            statut_lib: this.statutMap[`${statut}`]?.lib ?? `Statut ${statut}`,
            statut_color: this.statutMap[`${statut}`]?.color ?? 'default',
            _debut: debut ? debut.format('YYYY-MM-DD') : '',
            _fin: fin ? fin.format('YYYY-MM-DD') : '',
            _idagent: this.uidDe(e?.data_agent_absence ?? e?.agent_en_absence) || e?.idagent_en_absence || '',
            _idremplacant: this.uidDe(e?.data_remplacant_absence ?? e?.remplacant_absence) || e?.idremplacant_absence || '',
            _idtype: this.uidDe(e?.datatype_absence ?? e?.type_absence) || e?.idtype_absence || '',
            _processing: false,
        } as RowData;
    }

    private nomDe(bloc: any): string {
        if (!bloc || typeof bloc === 'string') return '';
        const p = bloc?.datapersonnel ?? bloc?.personnel ?? bloc;
        return `${p?.nom ?? ''} ${p?.prenom ?? ''}`.trim();
    }

    private uidDe(bloc: any): string {
        if (!bloc) return '';
        return typeof bloc === 'string' ? bloc : (bloc?.uid || bloc?.id || '');
    }

    /**
     * Le bloc `type_absence` du planning porte son libellé dans `libelle`,
     * là où les autres écrans RH lisent `type_absence` ou `lib_type_absence` :
     * les trois noms sont acceptés.
     */
    private libelleType(e: any): string {
        const t = e?.datatype_absence ?? e?.type_absence;
        if (!t) return '';
        if (typeof t === 'string') return '';   // seulement un uid : pas de libellé
        return t?.libelle || t?.type_absence || t?.lib_type_absence || '';
    }

    onSearch(value: string): void {
        const val = (value || '').trim().toLowerCase();
        this.filteredData = val
            ? this.dataBenef.filter(row =>
                Object.values(row).some(v => String(v).toLowerCase().includes(val))
            )
            : [...this.dataBenef];
        this.pageIndex = 1;
        this.majPage();
        this.construireCalendrier();
    }

    getInitials(fullName: string): string {
        if (!fullName?.trim()) return '?';
        const parts = fullName.trim().split(/\s+/);
        return parts.length >= 2
            ? (parts[0][0] + parts[1][0]).toUpperCase()
            : parts[0][0].toUpperCase();
    }

    // ══ Construction du calendrier ══════════════════════════════════════

    /**
     * Le mois affiché, étendu aux semaines entières : la grille commence un
     * lundi et finit un dimanche, comme un calendrier mural.
     */
    private construireCalendrier(): void {
        const debut = this.mois.clone().startOf('month').startOf('isoWeek');
        const fin = this.mois.clone().endOf('month').endOf('isoWeek');
        const aujourdhui = moment().format('YYYY-MM-DD');

        this.jours = [];
        this.semaines = [];
        let semaineCourante: { num: number; nb: number; mois: string } | null = null;

        for (const j = debut.clone(); j.isSameOrBefore(fin, 'day'); j.add(1, 'day')) {
            const iso = j.format('YYYY-MM-DD');
            this.jours.push({
                date: iso,
                num: j.date(),
                weekend: j.isoWeekday() > 5,
                horsMois: j.month() !== this.mois.month(),
                aujourdhui: iso === aujourdhui,
                dow: j.format('ddd'),
            });
            const num = j.isoWeek();
            if (!semaineCourante || semaineCourante.num !== num) {
                semaineCourante = {num, nb: 0, mois: j.date() <= 7 ? j.format('MMMM YYYY') : ''};
                this.semaines.push(semaineCourante);
            }
            semaineCourante.nb++;
        }

        // Une ligne par agent de la société, qu'il ait une absence ou non :
        // le calendrier sert aussi à voir qui est présent.
        const parAgent = new Map<string, RowData[]>();
        const noms = new Map<string, string>();
        for (const a of this.agents) {
            parAgent.set(a.uid, []);
            noms.set(a.uid, a.nom);
        }
        for (const row of this.filteredData) {
            const cle = row._idagent || row.lib_agent_absence || row.uid;
            if (!parAgent.has(cle)) parAgent.set(cle, []);
            parAgent.get(cle)!.push(row);
            if (row.lib_agent_absence) noms.set(cle, row.lib_agent_absence);
        }

        this.teintes.clear();
        const vus = new Map<string, Teinte>();

        this.lignes = [...parAgent.entries()]
            .map(([cle, plans]) => {
                const nom = noms.get(cle) || plans[0]?.lib_agent_absence || 'Agent inconnu';
                const cases: CaseJour[] = this.jours.map(j => {
                    const plan = plans.find(p => p._debut && p._fin
                        && j.date >= p._debut && j.date <= p._fin);
                    const couleur = plan ? this.teinteDe(plan, vus) : undefined;
                    return {
                        num: j.num,
                        weekend: j.weekend,
                        horsMois: j.horsMois,
                        aujourdhui: j.aujourdhui,
                        plan,
                        couleur,
                        debutSegment: !!plan && j.date === plan._debut,
                        finSegment: !!plan && j.date === plan._fin,
                    };
                });
                const joursMois = cases.filter(c => c.plan && !c.horsMois).length;
                return {idagent: cle, nom, joursMois, cases};
            })
            // Une recherche ne doit pas laisser l'écran plein d'agents sans rapport.
            .filter(l => !this.searchValue.trim()
                || l.nom.toLowerCase().includes(this.searchValue.trim().toLowerCase())
                || l.cases.some(c => !!c.plan))
            // Le champ de la colonne des agents, lui, ne garde que les noms visés.
            .filter(l => !this.rechercheAgent.trim()
                || l.nom.toLowerCase().includes(this.rechercheAgent.trim().toLowerCase()))
            .sort((a, b) => a.nom.localeCompare(b.nom));

        this.legende = [...vus.entries()].map(([libelle, couleur]) => ({libelle, couleur}));
        setTimeout(() => this.syncHScroll());
    }

    /** Une teinte par type d'absence, stable tant que la liste ne change pas. */
    private teinteDe(plan: RowData, vus: Map<string, Teinte>): Teinte {
        const cle = plan.type_absence || plan._idtype || 'Absence';
        if (!this.teintes.has(cle)) {
            const teinte = PlanificationComponent.PALETTE[this.teintes.size % PlanificationComponent.PALETTE.length];
            this.teintes.set(cle, teinte);
            vus.set(cle, teinte);
        }
        return this.teintes.get(cle)!;
    }

    /** L'infobulle d'une case : tout ce que la pastille ne peut pas dire. */
    infobulle(c: CaseJour): string {
        const p = c.plan;
        if (!p) return '';
        const type = p.type_absence || 'Absence';
        const remplacant = p.lib_agent_remplacant ? ` — remplacé par ${p.lib_agent_remplacant}` : '';
        return `${type} : ${p.periode} (${p.duree})${remplacant} — ${p.statut_lib}`;
    }

    // ── Actions ───────────────────────────────────────────────

    /** Clic sur une case : modifier la planification, ou en créer une ce jour-là. */
    clicCase(ligne: LigneCalendrier, c: CaseJour): void {
        if (c.plan) {
            this.openModal(c.plan);
            return;
        }
        const jour = this.jours[ligne.cases.indexOf(c)];
        this.openModal({
            _idagent: ligne.idagent,
            _debut: jour?.date || '',
            _fin: jour?.date || '',
            absence_year_at: this.annee,
        });
    }

    openModal(row?: any): void {
        this.dataLigne = row || {};
        this.modalOpen = true;
    }

    handleModal(rafraichir: boolean): void {
        this.modalOpen = false;
        this.dataLigne = {};
        if (rafraichir) this.loadData();
    }

    // ══ Consommation : du planning vers les absences ════════════════════
    //
    // Tant qu'une planification n'est que prévisionnelle, elle ne vit que dans
    // `save-planning-absence`. Quand elle convient, on la **consomme** : le popup
    // `app-consommer-modal` reprend la méthode de /rh/absence pour créer
    // l'autorisation réelle, puis marque la planification `statut_absence = 1`
    // pour que le report ne puisse pas se refaire.

    modalConsoOpen = false;
    ligneConso: any = {};

    /** Vrai quand la planification a déjà été reportée dans les absences. */
    consommee(row: RowData): boolean {
        return Number(row?.statut_absence ?? 0) === 1;
    }

    consommer(row: RowData): void {
        if (row._processing) return;

        if (this.consommee(row)) {
            Swal.fire({
                title: 'Déjà consommée',
                text: "Cette planification a déjà été ajoutée aux absences : le report ne se fait qu'une fois.",
                icon: 'info',
                confirmButtonText: 'OK',
                confirmButtonColor: '#1d4ed8',
            });
            return;
        }

        this.ligneConso = row;
        this.modalConsoOpen = true;
    }

    handleConsoModal(rafraichir: boolean): void {
        this.modalConsoOpen = false;
        this.ligneConso = {};
        if (rafraichir) this.loadData();
    }

    supprimer(row: RowData): void {
        if (row._processing) return;
        Swal.fire({
            title: 'Supprimer la planification',
            html: `La planification de <strong>${row.lib_agent_absence}</strong> (${row.periode}) sera définitivement supprimée.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Oui, supprimer',
            cancelButtonText: 'Annuler',
            confirmButtonColor: '#dc2626',
            cancelButtonColor: '#94a3b8',
            reverseButtons: true,
        }).then(result => {
            if (!result.isConfirmed) return;

            row._processing = true;
            this.httService.postData(
                `${environment.api_url}auth/:save-planning-absence`,
                {action: 3, uid: row.uid, idsociete: this.users?.datasociete?.uid ?? ''},
                this.users?.access_token || ''
            ).toPromise()
                .then((res: any) => {
                    row._processing = false;
                    if (res?.body?.status || res?.body?.success) {
                        Swal.fire({
                            title: 'Planification supprimée',
                            icon: 'success',
                            confirmButtonText: 'OK',
                            confirmButtonColor: '#16a34a',
                        });
                        this.loadData();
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
        });
    }
}
