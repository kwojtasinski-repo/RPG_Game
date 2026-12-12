# RPG GAME
> Simple RPG game application

The web application grew out of the console game described below. Start with the [documentation index](docs/README.md) for its architecture, domain model and patterns.

For development with Codex, Claude Code or GitHub Copilot, start with the [shared working instructions](AGENTS.md).

## Table of contents
* [General info](#general-info)
* [Technologies](#technologies)
* [Project](#Project)
* [Screens](#Screens)

## General info
RPG_Game is a console app in which player is supposed to defend his kingdom from enemies. Player has to face with enemies like archers, knights, dragons. Game has three difficulty levels: easy, medium and hard. With each battle, it becomes more difficult to kill enemies, regardless of the difficulty level. Player's health, attack and healing are upgraded with each level. Project was created in C#

## Technologies
* .NET Core
* LINQ
* FluentAssertions
* Moq
* XUnit
* Used data format: XML

## Project 
Project is divided into 4 folders, which are shown on the figures below:

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/Solution1.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/Solution2.PNG">
</p>

Main program is located in RPG_GAME folder. Folder Core contains classes of Objects. The service folder has classes designed to handle creation, modification and deletion of objects. This project has several unit tests which test functionality of creating, modyfication and deletion of objects.

On the figure below shown scheme of Core classes with their dependencies:

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/schemat_klas_Core.PNG">
</p>

On the figure below shown scheme of Service classes with their dependencies:

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/schemat_klas_Service.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/schemat_klas_ServiceManager.PNG">
</p>

## Screens
On the figures below shown screens of game:

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen1.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen2.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen3.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen4.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen5.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen6.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen7.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen8.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen9.PNG">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/kamasjdev/RPG_Game/master/screen10.PNG">
</p>
