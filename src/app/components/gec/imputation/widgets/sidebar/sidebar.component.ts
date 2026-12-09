import { Component, EventEmitter, Input, Output } from '@angular/core';

import { AddLabelModalComponent } from '../../../../../shared/components/ui/modal/add-label-modal/add-label-modal.component';
import { ComposeEmailModalComponent } from '../compose-email-modal/compose-email-modal.component';
import { SvgIconComponent } from "../../../../../shared/components/ui/svg-icon/svg-icon.component";
import { emailSidebar, emailTags } from '../../../../../shared/data/email';

@Component({
  selector: 'app-sidebar',
  imports: [SvgIconComponent, ComposeEmailModalComponent, AddLabelModalComponent],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.scss'
})

export class SidebarComponent {

  @Output() currentTab = new EventEmitter<string>();
  /** Remonte la création d'une imputation pour que la liste se rafraîchisse. */
  @Output() imputationCreated = new EventEmitter<void>();

  /** Chargement en cours : les compteurs cèdent la place à un indicateur. */
  @Input() chargement: boolean = false;

  /**
   * Onglet imposé de l'extérieur, quand un lien profond ouvre une imputation
   * qui n'est pas dans « Reçues ». Le réglage ne réémet rien : c'est le parent
   * qui sait déjà où il va, le prévenir ferait une boucle.
   */
  @Input() set onglet(valeur: string) {
    if (valeur && valeur !== this.activeTab) this.activeTab = valeur;
  }

  public emailSidebar = emailSidebar;
  public emailTags = emailTags;
  public activeTab = 'inbox';
  public emailModalOpen: boolean = false;
  public labelModalOpen: boolean = false;
  public sidebarOpen: boolean = false;

  ngOnInit() {
    this.currentTab.emit(this.activeTab);
  }

  handleTabChange(value: string) {
    this.activeTab = value;
    this.currentTab.emit(this.activeTab);
  }

  composeEmail(){
    this.emailModalOpen = true;
  }

  openLabelModal() {
    this.labelModalOpen = true;
  }

  handleModalOpen(value: boolean) {
    if(this.emailModalOpen) {
      this.emailModalOpen = value
    }

    if(this.labelModalOpen) {
      this.labelModalOpen = value
    }
  }
  
  toggleSidebar() {
    this.sidebarOpen = !this.sidebarOpen;
  }
}
