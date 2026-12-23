import {AfterViewInit, Component, ElementRef, HostListener, OnInit, ViewChild} from '@angular/core';
import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import {NzTableModule} from "ng-zorro-antd/table";
import {NzInputModule} from "ng-zorro-antd/input";
import {NzIconModule} from "ng-zorro-antd/icon";
import {NzTagModule} from "ng-zorro-antd/tag";
import {NzSelectModule} from "ng-zorro-antd/select";
import {NzTooltipDirective} from 'ng-zorro-antd/tooltip';
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import {SelectionModel} from "@angular/cdk/collections";
import {FlatTreeControl} from "@angular/cdk/tree";
import {getParent, NzTreeFlatDataSource, NzTreeFlattener, NzTreeViewModule} from "ng-zorro-antd/tree-view";
import {NzSplitterModule} from "ng-zorro-antd/splitter";
import {FlatNode, TreeNode} from "./tree-node.model";
import Swal from "sweetalert2";
import {DomSanitizer, SafeHtml} from "@angular/platform-browser";
import {AddModalComponent} from "./add-modal/add-modal.component";
import html2canvas from 'html2canvas';


const TREE_DATA: TreeNode[] = [];

@Component({
    selector: 'app-categorie',
    imports: [
        CommonModule,
        CardComponent,
        NzTableModule,
        NzInputModule,
        NzIconModule,
        NzTagModule,
        NzSelectModule,
        NzTooltipDirective,
        FormsModule,
        FeatherIconComponent,
        NzTreeViewModule,
        NzSplitterModule,
        AddModalComponent
    ],
    templateUrl: './categorie.component.html',
    styleUrl: './categorie.component.scss',
})
export class CategorieComponent implements OnInit, AfterViewInit {
    // ── Ascenseur horizontal dessiné (les barres natives sont masquées sur iOS) ──
    @ViewChild('tableWrap') tableWrap?: ElementRef<HTMLDivElement>;
    @ViewChild('hBar') hBar?: ElementRef<HTMLDivElement>;
    hScrollVisible = false;     // le tableau déborde-t-il ?
    hScrollMore = false;        // reste-t-il des colonnes à droite ?
    thumbWidth = 0;
    thumbLeft = 0;
    private dragging = false;
    private dragStartX = 0;
    private dragStartScroll = 0;

    dataSociete: any = [];
    dataLigne: any = [];
    private users: any = [];
    errorTexte: string = '';
    isloading: boolean = false;
    modalOpen: boolean = false;


    searchValue = '';

    // ══ Vue courante ════════════════════════════════════════════════════
    // Les deux onglets montrent la même hiérarchie et la même page :
    // le tableau pour travailler, l'organigramme pour la lire d'un coup d'œil.
    vue: 'liste' | 'organigramme' = 'liste';

    changerVue(v: 'liste' | 'organigramme'): void {
        this.vue = v;
        // Le tableau mesure sa largeur au rendu : masqué, il mesurait zéro.
        if (v === 'liste') setTimeout(() => this.syncHScroll());
    }

    // ══ Zoom et export de la vue complète ═══════════════════════════════
    // Mêmes réglages que l'organigramme de /user/nomination, pour que les
    // deux écrans se manipulent pareil.
    @ViewChild('ogChart') ogChart?: ElementRef<HTMLDivElement>;
    // 70 % par defaut : un plan de classement complet ne tient pas a l'echelle 1.
    zoomLevel: number = 0.7;
    readonly ZOOM_STEP = 0.1;
    readonly ZOOM_MIN = 0.3;
    readonly ZOOM_MAX = 2.0;
    isDownloading: boolean = false;

    zoomIn(): void {
        this.zoomLevel = Math.min(this.ZOOM_MAX, +(this.zoomLevel + this.ZOOM_STEP).toFixed(1));
    }

    zoomOut(): void {
        this.zoomLevel = Math.max(this.ZOOM_MIN, +(this.zoomLevel - this.ZOOM_STEP).toFixed(1));
    }

    resetZoom(): void {
        this.zoomLevel = 0.7;
    }

    /**
     * Enregistre l'organigramme en PNG.
     * Le zoom est remis à 100 % le temps de la capture : `zoom` rétrécit le
     * rendu, donc exporter dézoomé donnerait une image floue et tronquée.
     */
    async telechargerVue(): Promise<void> {
        if (this.isDownloading) return;

        const zoomAvant = this.zoomLevel;
        this.isDownloading = true;
        this.zoomLevel = 1;

        try {
            // Laisser le navigateur redessiner à l'échelle 1 avant de capturer.
            await new Promise<void>(resolve => setTimeout(resolve, 60));

            const el = this.ogChart?.nativeElement as HTMLElement;
            if (!el) return;

            const canvas = await html2canvas(el, {
                scale: 2,                 // ×2 pour une image nette
                backgroundColor: '#ffffff',
                useCORS: true,
                logging: false,
            });

            // Marges autour du dessin, sinon les cartes touchent le bord.
            const marge = 60;
            const sortie = document.createElement('canvas');
            sortie.width = canvas.width + marge * 2;
            sortie.height = canvas.height + marge * 2;

            const ctx = sortie.getContext('2d')!;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, sortie.width, sortie.height);
            ctx.drawImage(canvas, marge, marge);

            const lien = document.createElement('a');
            lien.download = `series_${new Date().toISOString().slice(0, 10)}.png`;
            lien.href = sortie.toDataURL('image/png');
            lien.click();
        } catch (err) {
            console.log("export organigramme ==> erreur", err);
            Swal.fire({
                title: "L'export de l'organigramme a échoué.",
                icon: 'error',
                confirmButtonText: 'OK'
            });
        } finally {
            this.zoomLevel = zoomAvant;
            this.isDownloading = false;
        }
    }

    // ══ Pagination ══════════════════════════════════════════════════════
    // Elle porte sur les séries RACINES : une sous-série reste avec sa mère,
    // sinon une page couperait une branche en deux.
    // Elle ne vaut QUE pour l'onglet Liste : la vue complète dessine tout.
    pageIndex = 1;
    pageSize = 10;
    readonly taillesPage = [10, 20, 50, 100];
    // Racines après filtre de recherche, toutes pages confondues.
    racines: TreeNode[] = [];
    // Toutes les séries, sous-séries comprises : c'est le total affiché.
    totalNoeuds = 0;

    get totalRacines(): number {
        return this.racines.length;
    }

    get totalPages(): number {
        return Math.max(1, Math.ceil(this.racines.length / this.pageSize));
    }

    /** Nom de la société, tronc de l'organigramme. */
    get nomSociete(): string {
        return this.users?.datasociete?.raison_sociale
            || this.users?.datasociete?.libelle
            || 'Société';
    }

    /** Pousse la tranche courante dans l'arbre affiché. */
    majPage(): void {
        if (this.pageIndex > this.totalPages) this.pageIndex = this.totalPages;
        const debut = (this.pageIndex - 1) * this.pageSize;
        this.dataSource.setData(this.racines.slice(debut, debut + this.pageSize));
        setTimeout(() => this.syncHScroll());
    }

    allerPage(p: number): void {
        if (p < 1 || p > this.totalPages) return;
        this.pageIndex = p;
        this.majPage();
    }

    changerTaille(taille: number): void {
        this.pageSize = Number(taille) || 10;
        this.pageIndex = 1;
        this.majPage();
    }

    // ── Données ──────────────────────────────────────────────

    filteredData: any = [];

    private dataBenef: any = [];


    /**
     *Systeme tree view
     */


    treeData: TreeNode[] = TREE_DATA;


    private transformer = (node: TreeNode, level: number): FlatNode => ({
        expandable: !!node.children && node.children.length > 0,
        name: node.name,
        name_categories: node.name_categories,
        code_categories: node.code_categories,
        actif: node.actif ?? true,
        position: node.position,
        key: node.key,
        id: node.id,
        level,
        disabled: !!node.disabled
    });

    treeControl = new FlatTreeControl<FlatNode>(
        node => node.level,
        node => node.expandable
    );

    treeFlattener = new NzTreeFlattener<TreeNode, FlatNode>(
        this.transformer,
        node => node.level,
        node => node.expandable,
        node => node.children
    );

    dataSource = new NzTreeFlatDataSource(this.treeControl, this.treeFlattener);
    private allData: any = [];

    readonly hasChild = (_: number, node: FlatNode): boolean => node.expandable;
// Dans le TypeScript, ajoutez cette condition
    hasNoChild = (_: number, node: FlatNode): boolean =>
        !node.expandable && node.level === 0;

// Par ceci, avec comparaison par key
    selectListSelection = new SelectionModel<FlatNode>(
        false,   // single select
        [],      // valeurs initiales
        true,    // emit changes
        (a, b) => a.key === b.key  // ← comparaison par uid, pas par référence
    );

    constructor(private autor: Authorization, private httService: HttpService, private sanitizer: DomSanitizer) {

    }


    // ══ Ascenseur horizontal personnalisé ═══════════════════════════════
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
        const rect = bar.getBoundingClientRect();
        const maxScroll = el.scrollWidth - el.clientWidth;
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
        bar.setPointerCapture(ev.pointerId);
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

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.showCategorieClassement('', '', '');
    }

    showCategorieClassement(idsociete: string = '', idtype_document: string = '', idcategories: string = '') {
        this.isloading = true;
        this.dataBenef = [];
        this.httService.getData(`${environment.api_url}api/:save-categorie-plan-classement?idsociete=${idsociete}&idtype_document=${idtype_document}&idcategories=${idcategories}`, false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;

                if (res.body.status || res.body.success) {
                    this.dataBenef = res.body.data.map((e: any) => {
                        return {
                            ...e
                        }
                    });

                    this.treeData = this.mapApiToTree(this.dataBenef);
                    this.totalNoeuds = this.compterNoeuds(this.treeData);
                    // Repasse par la recherche en cours : un rechargement après
                    // enregistrement ne doit pas effacer le filtre saisi.
                    this.racines = this.searchValue
                        ? this.filterTree(this.treeData, this.searchValue.toLowerCase())
                        : this.treeData;
                    this.majPage();
                    console.log("res.body.data", res.body.data)
                    console.log("this.dataSource===", this.treeData)

                }
            })
            .catch((err) => {
                this.isloading = false;
            });

    }

    handleAction(value: any) {
    }

    openModal(e?: any, sens?: string) {
        let parent: any = this.findParent(this.treeData, e.id);
        this.modalOpen = true;
        this.dataLigne = {
            ...e,
            sens: sens,
            parent: sens == 'a' ? e.key : (parent?.key || ''),
            idcategories: (sens == 'a' || sens == 'm') ? e.key : '',
        };
    }

    openToNew(row?: any) {
        this.modalOpen = true;
        this.dataLigne = row || {};
    }


    async deleteFolder(e?: any) {
        const isActif = e.actif;
        let parent: any = this.findParent(this.treeData, e.id);

        const result = await Swal.fire({
            html: `
      <div style="margin-top: 8px;">
        <p style="font-size: 17px; font-weight: 700; color: #0F172A; margin-bottom: 10px;">
          Êtes-vous sûr de vouloir supprimer cette catégorie/sous-catégorie ?
        </p>
        <p style="font-size: 13px; color: #64748B; margin: 0;">
          La catégorie/sous-catégorie (${e.name}) sera supprimé de la liste.
        </p>
      </div>
    `,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Oui, supprimer',
            cancelButtonText: 'Annuler',
            confirmButtonColor: isActif ? '#EF4444' : '#10B981',
            cancelButtonColor: '#94A3B8',
            reverseButtons: true,
            customClass: {
                popup: 'swal-custom-popup',
                confirmButton: 'swal-custom-confirm',
                cancelButton: 'swal-custom-cancel',
            },
            didOpen: () => {
                const icon = document.querySelector('.swal2-icon.swal2-question') as HTMLElement;
                if (icon) {
                    const color = isActif ? 'rgb(179 179 179)' : 'rgb(179 179 179)';
                    icon.style.borderColor = color;
                    icon.style.color = color;
                    icon.style.borderWidth = '2px';
                    icon.style.width = '64px';
                    icon.style.height = '64px';

                    // ← ajout pour corriger la déformation du "?"
                    const content = icon.querySelector('.swal2-icon-content') as HTMLElement;
                    if (content) {
                        content.style.fontSize = '36px';
                        content.style.lineHeight = '1';
                    }
                }
            },
        });

        if (result.isConfirmed) {
            let payload = {
                "action": 3,
                "idcategories": e.key,
                "name_categories": e.name,
                "code_categories": e.code_categories || '',
                "idsociete": "",
                position: e.position,
                "actif": e.actif,
                "parent": parent?.key || '',
            }
            console.log("payload ===", payload)
            this.httService.postData(`${environment.api_url}api/:save-categorie-plan-classement`, payload, this.users?.access_token)
                .toPromise()
                .then((res: any) => {
                    if (res.body.status || res.body.success) {
                        this.showCategorieClassement('', '', '');
                        Swal.fire({
                            title: res?.body?.message,
                            icon: 'success',
                            confirmButtonText: 'OK'
                        })
                    } else {
                        Swal.fire({
                            title: res?.body?.message,
                            icon: 'error',
                            confirmButtonText: 'OK'
                        })
                    }
                })
                .catch((err) => {
                    console.log("err?.error ===", err?.error)
                    Swal.fire({
                        title: err?.error?.err?.message || 'Une erreur est survenue.',
                        icon: 'error',
                        confirmButtonText: 'OK'
                    })
                });
        }
    }


    /**
     * Active ou désactive une série (action 4 de l'API).
     * Une série désactivée reste dans la liste mais ne doit plus être proposée
     * au classement : d'où le bandeau d'état plutôt qu'une suppression.
     */
    async basculerActif(e: any) {
        const actifActuel = !!e?.actif;
        const parent: any = this.findParent(this.treeData, e.id);

        const result = await Swal.fire({
            html: `
      <div style="margin-top: 8px;">
        <p style="font-size: 17px; font-weight: 700; color: #0F172A; margin-bottom: 10px;">
          ${actifActuel ? 'Désactiver' : 'Réactiver'} cette série ?
        </p>
        <p style="font-size: 13px; color: #64748B; margin: 0;">
          « ${e?.name} » ${actifActuel
                ? 'ne sera plus proposée au classement des documents.'
                : 'sera de nouveau proposée au classement des documents.'}
        </p>
      </div>`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: actifActuel ? 'Oui, désactiver' : 'Oui, réactiver',
            cancelButtonText: 'Annuler',
            confirmButtonColor: actifActuel ? '#F59E0B' : '#10B981',
            cancelButtonColor: '#94A3B8',
            reverseButtons: true,
        });

        if (!result.isConfirmed) return;

        const payload = {
            "action": 4,
            "idcategories": e.key,
            "name_categories": e.name_categories || e.name,
            "code_categories": e.code_categories || '',
            "idsociete": "",
            "position": e.position,
            "actif": !actifActuel,
            "parent": parent?.key || '',
        };
        console.log("payload bascule ===", payload);

        this.httService.postData(`${environment.api_url}api/:save-categorie-plan-classement`, payload, this.users?.access_token)
            .toPromise()
            .then((res: any) => {
                if (res.body.status || res.body.success) {
                    this.showCategorieClassement('', '', '');
                    Swal.fire({title: res?.body?.message, icon: 'success', confirmButtonText: 'OK'});
                } else {
                    Swal.fire({title: res?.body?.message, icon: 'error', confirmButtonText: 'OK'});
                }
            })
            .catch((err) => {
                Swal.fire({
                    title: err?.error?.err?.message || 'Une erreur est survenue.',
                    icon: 'error',
                    confirmButtonText: 'OK'
                });
            });
    }

    handleModal(value: boolean) {
        if (value) {
            this.showCategorieClassement('', '', '');
        }
        this.modalOpen = false;
    }


    /**
     * Systeme tree view
     */

    /**
     * Transforme un élément d'API en nœud d'arbre.
     * `actif` arrive tantôt en booléen, tantôt en 0/1 ou "0"/"1".
     */
    private versNoeud(item: any, enfants: TreeNode[] = []): TreeNode {
        const code = item?.code_categories || '';
        return {
            name: `${code}${code ? ' - ' : ''}${item?.name_categories || ''}`,
            key: item?.uid,
            name_categories: item?.name_categories,
            code_categories: code,
            id: item?.id,
            position: item?.position ?? item?.lft,
            actif: `${item?.actif}` !== 'false' && `${item?.actif}` !== '0' && item?.actif !== null,
            apiLevel: item?.level,
            disabled: false,
            children: enfants.length ? enfants : undefined,
        } as TreeNode;
    }

    /** Référence du parent, quel que soit le nom de champ employé par l'API. */
    private refParent(item: any): string {
        const v = item?.parent ?? item?.idparent ?? item?.parent_uid
            ?? item?.uid_parent ?? item?.idcategories_parent;
        if (v === null || v === undefined) return '';
        if (typeof v === 'object') return `${v.uid ?? v.id ?? ''}`;
        return `${v}`;
    }

    /**
     * Reconstruit la hiérarchie des séries. L'API peut la livrer de trois façons
     * selon les endpoints : enfants imbriqués, référence au parent, ou bornes
     * d'ensemble emboîté (`lft`/`rgt`). Les trois sont traitées, et à défaut la
     * liste reste plate plutôt que de perdre des lignes.
     */
    mapApiToTree(data: any[]): TreeNode[] {
        if (!Array.isArray(data) || !data.length) return [];

        // 1. Enfants déjà imbriqués par le serveur.
        if (data.some((e: any) => Array.isArray(e?.children) && e.children.length)) {
            return data.map((e: any) => this.versNoeud(e, this.mapApiToTree(e.children || [])));
        }

        // 2. Chaque ligne désigne son parent. L'identifiant cité peut être
        //    l'uid ou l'id : on indexe les deux.
        if (data.some((e: any) => !!this.refParent(e))) {
            const parIdentifiant = new Map<string, any>();
            data.forEach((e: any) => {
                if (e?.uid) parIdentifiant.set(`${e.uid}`, e);
                if (e?.id !== undefined && e?.id !== null) parIdentifiant.set(`${e.id}`, e);
            });

            const enfantsDe = new Map<any, any[]>();
            const racines: any[] = [];
            data.forEach((e: any) => {
                const pere = parIdentifiant.get(this.refParent(e));
                // Un parent absent de la liste (filtrée, supprimé) : la ligne
                // remonte à la racine au lieu de disparaître.
                if (pere && pere !== e) {
                    enfantsDe.set(pere, [...(enfantsDe.get(pere) || []), e]);
                } else {
                    racines.push(e);
                }
            });

            const construire = (item: any): TreeNode =>
                this.versNoeud(item, (enfantsDe.get(item) || []).map(construire));
            return racines.map(construire);
        }

        // 3. Ensemble emboîté : un nœud est enfant du dernier ouvert dont la
        //    borne droite englobe la sienne.
        if (data.every((e: any) => e?.lft !== undefined && e?.rgt !== undefined)) {
            const tries = [...data].sort((a: any, b: any) => Number(a.lft) - Number(b.lft));
            const racines: TreeNode[] = [];
            const pile: { item: any; noeud: TreeNode }[] = [];

            tries.forEach((item: any) => {
                const noeud = this.versNoeud(item);
                while (pile.length && Number(pile[pile.length - 1].item.rgt) < Number(item.rgt)) {
                    pile.pop();
                }
                const pere = pile[pile.length - 1];
                if (pere) {
                    pere.noeud.children = [...(pere.noeud.children || []), noeud];
                } else {
                    racines.push(noeud);
                }
                pile.push({item, noeud});
            });
            return racines;
        }

        // 4. Rien ne permet de hiérarchiser : liste plate.
        return data.map((e: any) => this.versNoeud(e));
    }

    /** Nombre total de séries, sous-séries comprises. */
    private compterNoeuds(nodes: TreeNode[]): number {
        return (nodes || []).reduce(
            (total, n: any) => total + 1 + this.compterNoeuds(n.children || []), 0);
    }

    onNodeSelect(node: FlatNode): void {
        // Si déjà sélectionné → désélectionner et revenir à tout
        if (this.selectListSelection.isSelected(node)) {
            this.selectListSelection.deselect(node);
            this.filteredData = this.allData;
            return;
        }

        // Désélectionner tout puis sélectionner le nœud cliqué
        this.selectListSelection.clear();
        this.selectListSelection.select(node);

        const treeNode: any = this.findNode(this.treeData, node.key);
        const rows = treeNode?.children?.length > 0
            ? treeNode.children
            : [treeNode];

        this.filteredData = rows
            .filter((n: any) => !!n)
            .map((n: any) => this.nodeToRow(n!));

        console.log(this.filteredData)
    }

// Convertit un TreeNode vers le format attendu par le tableau
    private nodeToRow(node: TreeNode): any {
        return {
            uid: node.key,
            position: node.position,
            actif: node.actif,
            apiLevel: node.apiLevel,
        };
    }

// Retrouve un TreeNode par uid (utile pour [class.op-row-selected])
    getNodeByUid(uid: any): TreeNode | undefined {
        return this.findNode(this.treeData, uid);
    }

    private findNode(nodes: TreeNode[], uid: string): TreeNode | undefined {
        for (const n of nodes) {
            if (n.key === uid) return n;
            if (n.children) {
                const found = this.findNode(n.children, uid);
                if (found) return found;
            }
        }
        return undefined;
    }

    isRowSelected(uid: string): boolean {
        const node: any = this.findNode(this.treeData, uid);
        return node ? this.selectListSelection.isSelected(node) : false;
    }

    onSearch(value: string): void {
        this.searchValue = value;
        // Toute recherche renvoie en page 1 : rester page 3 d'un résultat
        // qui n'a plus qu'une page donnerait un tableau vide.
        this.pageIndex = 1;

        if (!value || value.trim() === '') {
            this.racines = this.treeData;
            this.majPage();
            setTimeout(() => {
                const first = this.treeControl.dataNodes?.[0];
                if (first) this.treeControl.expand(first);
            }, 0);
            return;
        }

        this.racines = this.filterTree(this.treeData, value.toLowerCase());
        this.majPage();
        // Tout déplier : une correspondance peut être une sous-série.
        setTimeout(() => this.treeControl.expandAll(), 0);
    }

// Filtre récursif — garde un nœud si lui ou un de ses enfants correspond
    private filterTree(nodes: TreeNode[], search: string): TreeNode[] {
        const result: TreeNode[] = [];
        for (const node of nodes) {
            const matches = node.name?.toLowerCase().includes(search);
            const filteredChildren = node.children?.length
                ? this.filterTree(node.children, search)
                : [];

            if (matches || filteredChildren.length > 0) {
                result.push({
                    ...node,
                    children: filteredChildren.length > 0 ? filteredChildren : node.children
                });
            }
        }
        return result;
    }

    highlightMatch(text: string, search: string): SafeHtml {
        if (!search || !text) return text;
        const regex = new RegExp(`(${search})`, 'gi');
        const highlighted = text.replace(
            regex,
            '<mark style="background:#FEF08A;color:#713F12;border-radius:2px;padding:0 2px">$1</mark>'
        );
        return this.sanitizer.bypassSecurityTrustHtml(highlighted);
    }

    findParent(nodes: any[], childId: number, parent: any = null): any {

        for (const node of nodes) {

            // enfant trouvé
            if (node.id === childId) {
                return parent;
            }

            // chercher dans les enfants
            if (node.children && node.children.length > 0) {

                const result = this.findParent(
                    node.children,
                    childId,
                    node
                );

                if (result) {
                    return result;
                }
            }
        }

        return null;
    }
}